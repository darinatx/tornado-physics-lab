/**
 * Damage to a typed building (Spec 22): capacities drawn once from its own stream, permanent
 * failures, what falls with what, and the degree of damage from what is missing.
 */
import { AIR_DENSITY } from "../../config/atmosphere";
import { BLOCK_CAPACITY, BLOCK_CP, BLOCK_PARTS, BLOCK_TYPES, blockClassFactor, DAMAGE_SECTIONS, DOD_RULES, PARTY_GAP, roofCps, ROUND, UNIT } from "../../config/blockTypes";
import type { CapacityKey, BlockCapacities, BlockPart, DamageMeasure, DamageRule } from "../../config/blockTypes";
import { APC_TAU, CP, CP_FREESTANDING, CPI, FRAGILITY } from "../../config/buildings";
import { MS_PER_MPH } from "../../config/units";
import type { Vec3 } from "../math/vec";
import { lognormal } from "../damage/building";
import { deficitAfter, faceCp, faceNormal, velocityPressure } from "../damage/loads";
import { createRng } from "../math/rng";
import { LOCAL_NORMALS } from "../damage/layout";
import { bayAt } from "./contact";
import { bayCenter, blockToWorld, layoutBlock, unbracedRoof, worldToBlock } from "./layout";
import {
  bayCapacity,
  cellCapacity,
  cladShare,
  frameCapacity,
  frameLoad,
  frameShear,
  freeStanding,
  parapetCp,
  roofUplift,
  roomCpi,
  openShare,
  roomOpenings,
  SHEAR_MAX,
  wallNet,
} from "./loads";
import { boltCount, isRound, riseOf, roundChecks, roundDod, roundScreen, sideAt, storyOf, emptyDown, fullFrom } from "./round";
import { BAY, BAY_GONE, CELL, CELL_GONE, noParapet } from "./types";
import type { BlockBuilding, BlockFailure, BlockImpact, BlockScreen, BlockSpec, WallBay } from "./types";
import { unitBare, tieForce, unitBreakup, unitRoll, unitScreen, unitSlide } from "./unit";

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
  const cap = (p: CapacityKey) => {
    // Always one draw per part, so a different base or class keeps the same scatter.
    const scatter = lognormal(rng, p === "cover" ? FRAGILITY.coverScatter : FRAGILITY.partScatter);
    return (caps[p] ?? Infinity) * blockClassFactor(spec.type, p, spec.cls) * quality * scatter;
  };
  const metal = t.family === "metal";
  const framed = t.family === "framed";
  const { bays, cells } = L;
  const each = <T,>(a: readonly T[], f: (x: T) => number) => Float32Array.from(a, f);

  const total = Object.fromEntries(BLOCK_PARTS.map((p) => [p, 0])) as Record<BlockPart, number>;
  const count = (p: BlockPart, n: number) => {
    if (caps[p] !== undefined) total[p] += n;
  };
  const endWall = (face: number) => face % 2 === 0 && caps.endWall !== undefined;
  const ring = bays.length / L.stories;
  /** The roof's cells, but for those a penthouse stands on. */
  const lid = cells.filter((c) => !c.story && !c.covered).length;
  /** Has this bay none of a part, since another block stands against it? */
  const none = (w: (typeof bays)[number], bit: number) => ((w.inner ?? 0) & bit) !== 0;
  count("trim", bays.filter((w) => !w.story && !none(w, BAY.trim)).length);
  count("glass", bays.filter((w) => w.glass).length);
  count("door", bays.filter((w, i) => w.door && leadOf(w, i) === i).length);
  if (t.parapet > 0) count("parapet", bays.filter((w) => !w.story && !noParapet(w, 0)).length); // over the top story's walls
  count("canopy", bays.filter((w) => w.canopy).length);
  count("cover", lid);
  count("deck", lid);
  count("roof", lid);
  count("floor", cells.filter((c) => c.story).length);
  count("purlin", lid);
  count("veneer", bays.filter((w) => !none(w, BAY.veneer)).length);
  if (t.spire) count("spire", 1);
  if (t.unit) for (const p of ["slide", "roll", "shell", "chassis", "wreck"] as const) total[p] = 1;
  count("hvac", cells.filter((c) => c.hvac).length);
  count("endWall", bays.filter((w) => endWall(w.face)).length);
  count("wall", bays.filter((w) => !endWall(w.face)).length);
  count("panel", bays.length + cells.length);
  if (t.round) for (const p of ["roof", "buckle", "wall", "foot", "wreck"] as const) total[p] = caps[p] !== undefined ? 1 : 0;
  if (t.round?.kind === "bin") total.roll = 1;
  count("crossWall", L.crossWalls.length);
  count("frame", framed ? 1 : L.frames.length);
  count("anchorage", L.frames.length);
  count("bracing", L.frames.length ? 1 : 0);

  const story = storyOf(spec);
  const rise = riseOf(spec);
  const height = L.floorY + L.stories * story;
  const samples = new Float64Array(L.samples.length * 3);
  L.samples.forEach((s, i) => {
    const w = blockToWorld(spec, s.x, s.y, s.z);
    samples.set([w.x, w.y, w.z], i * 3);
  });

  /** (Strengths are drawn in the order they stand in below: another order is another town.) */
  const drawDoors = () => {
    const d = each(bays, (w) => (w.door ? cap("door") : Infinity));
    bays.forEach((w, i) => (d[i] = d[leadOf(w, i)]!));
    return d;
  };

  const b: BlockBuilding = {
    ...spec,
    di: t.di,
    height,
    storyHeight: story,
    rise,
    top: height + Math.max(t.parapet, rise, t.spire?.height ?? 0),
    floorY: L.floorY,
    stories: L.stories,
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
    capDoor: drawDoors(),
    capParapet: each(bays, (w) => (t.parapet > 0 && !w.story && !none(w, BAY.parapet) ? cap("parapet") : Infinity)),
    capTrim: each(bays, (w) => (w.story || none(w, BAY.trim) ? Infinity : cap("trim"))),
    capCanopy: each(bays, (w) => (w.canopy ? cap("canopy") : Infinity)),
    capCover: each(cells, (c) => (c.story || c.covered ? Infinity : cap("cover"))),
    capDeck: each(cells, (c) => (c.story || c.covered ? Infinity : cap(metal ? "panel" : "deck"))),
    capHvac: each(cells, (c) => (c.hvac ? cap("hvac") : Infinity)),
    capRoof: each(cells, (c) => (c.covered ? Infinity : cap(metal ? "purlin" : c.story ? "floor" : "roof"))),
    capCross: each(L.crossWalls, () => cap("crossWall")),
    capAnchor: each(L.frames, () => cap("anchorage")),
    capFrame: framed ? Float32Array.of(cap("frame")) : each(L.frames, () => cap("frame")),
    capBracing: L.frames.length ? cap("bracing") : Infinity,
    capVeneer: each(bays, (w) => (caps.veneer !== undefined && !none(w, BAY.veneer) ? cap("veneer") : Infinity)),
    capSpire: t.spire ? cap("spire") : Infinity,
    capTies: t.unit ? tieForce(spec.width, cap("ties")) : t.round?.kind === "bin" && !spec.unbolted ? boltCount(spec) * cap("ties") : 0,
    capTrip: t.unit ? Math.min(1, cap("trip")) : 1,
    capUnit: t.unit ? { shell: cap("shell"), chassis: cap("chassis"), wreck: cap("wreck") } : { shell: Infinity, chassis: Infinity, wreck: t.round ? cap("wreck") : Infinity },
    capBuckle: t.round ? cap("buckle") : Infinity,
    capFoot: t.round ? cap("foot") : Infinity,
    bayState: new Uint8Array(bays.length),
    cellState: new Uint8Array(cells.length),
    crossDown: new Uint8Array(L.crossWalls.length),
    frameDown: new Uint8Array(framed ? 1 : L.frames.length),
    anchorDown: new Uint8Array(L.frames.length),
    hanging: new Uint8Array(bays.length),
    bracingDown: false,
    spireDown: false,
    shift: null,
    rolledAt: -1,
    dent: -1,
    deficitIn: new Float64Array(L.rooms),
    total,
    lost: Object.fromEntries(BLOCK_PARTS.map((p) => [p, 0])) as Record<BlockPart, number>,
    roofDown: 0,
    roofLifted: 0,
    log: [],
    peakMph: 0,
    dod: 0,
    ownDod: 0,
    rev: 0,
    impacts: [],
    screen: { inside: 0, outside: 0 },
  };
  b.screen = blockScreen(b);
  return b;
}

/** The bay a door is counted at: its own, or the first of a wide one's (Spec 25). */
const leadOf = (w: WallBay, i: number): number => (w.gate ? w.gate.bays[0]! : i);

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
  const lid = w.story * b.nx * b.nz;
  let gone = 0;
  for (let iz = 0; iz < b.nz; iz++) for (const col of [w.left, w.right]) if (b.cellState[lid + iz * b.nx + col]! & CELL.roof) gone++;
  return gone > b.nz;
}

/** Is a floor open to the sky: the lid and the walls of the story above it gone? */
function floorOpen(b: BlockBuilding, c: number): boolean {
  const over = c - b.nx * b.nz;
  if (over < 0 || !(b.cellState[over]! & CELL.roof)) return false;
  const ring = b.bays.length / b.stories;
  const first = b.cells[over]!.story * ring;
  for (let i = first; i < first + ring; i++) if (b.bays[i]!.cell === over && !(b.bayState[i]! & BAY.wall)) return false;
  return true;
}

/** Lids the wind can take: a framed building's floors stay. */
const lidsAtRisk = (b: BlockBuilding): number => (BLOCK_TYPES[b.type].family === "framed" ? b.nx * b.nz : b.cells.length);

/** A lid under a standing spire: the wind doesn't reach it. */
const underSpire = (b: BlockBuilding, story: number): boolean => story === 0 && b.total.spire > 0 && !b.spireDown;

const anchorSpan = (b: BlockBuilding): number => (b.height / b.depth) ** 2;

/**
 * The wind below which nothing can fail (Pa of velocity pressure): for every intact part, its
 * capacity now over the largest coefficient it can see. `inside`: parts that also carry the
 * internal pressure change; that adds at most |p_APC| / K_WALL to q (K_WALL is the smallest of
 * their coefficients' bounds).
 */
export function blockScreen(b: BlockBuilding): BlockScreen {
  const t = BLOCK_TYPES[b.type];
  if (t.round) return { inside: Infinity, outside: roundScreen(b) };
  let inside = Infinity;
  let outside = Infinity;
  const into = (cap: number, k: number) => {
    const q = cap / Math.max(k, K_WALL);
    if (q < inside) inside = q;
  };
  const out = (cap: number, k: number) => {
    if (cap / k < outside) outside = cap / k;
  };
  if (t.unit) out(unitScreen(b), 1);
  if (b.rolledAt >= 0) return { inside, outside };
  const cps = roofCps(t);
  for (let i = 0; i < b.bays.length; i++) {
    const st = b.bayState[i]!;
    if (!(st & BAY.trim)) out(b.capTrim[i]!, BLOCK_CP.trimEnd);
    if (!(st & BAY.canopy)) out(b.capCanopy[i]!, BLOCK_CP.canopy.front);
    if (!(st & BAY.veneer)) out(b.capVeneer[i]!, BLOCK_CP.veneerEnd);
    if (st & BAY.wall) continue;
    if (!(st & BAY.parapet)) out(b.capParapet[i]!, BLOCK_CP.parapet.windward);
    if (!(st & BAY.glass)) into(b.capGlass[i]!, K_WALL);
    if (!(st & BAY.door)) into(b.capDoor[i]!, K_WALL);
    into(bayCapacity(b, i), K_WALL);
  }
  const framed = t.family === "framed";
  const lids = lidsAtRisk(b);
  for (let c = 0; c < lids; c++) {
    const st = b.cellState[c]!;
    if (st & CELL.roof) continue;
    const z = b.cells[c]!.zone;
    if (b.cells[c]!.story) {
      if (floorOpen(b, c)) into(cellCapacity(b, c) + t.floorDead!, -BLOCK_CP.roof[z]! + CPI_MAX);
      continue;
    }
    if (underSpire(b, 0)) continue;
    if (!(st & CELL.deck)) {
      if (!(st & CELL.cover)) into(b.capCover[c]!, -cps.cover[z]! + CPI_MAX);
      into(b.capDeck[c]! + t.deckDead, -cps.deck[z]! + CPI_MAX);
    }
    if (!(st & CELL.hvac)) out(b.capHvac[c]!, BLOCK_CP.hvac);
    into(cellCapacity(b, c) + t.roofDead, -cps.roof[z]! + CPI_MAX);
  }
  if (!b.spireDown) out(b.capSpire, BLOCK_CP.spire);
  if (framed) {
    if (b.crossWalls.length) {
      reserve(0, b.rooms);
      roomOpenings(b, noCp, screenArea, screenCp);
      b.crossWalls.forEach((w, i) => {
        const open = openShare(b, screenArea[w.story]!);
        if (open > 0 && !b.crossDown[i]) out(b.capCross[i]!, CP_FREESTANDING * open);
      });
    }
    if (!b.frameDown[0]) out(b.capFrame[0]!, SHEAR_MAX);
  } else for (let i = 0; i < b.crossWalls.length; i++) if (!b.crossDown[i] && crossFree(b, i)) out(b.capCross[i]!, CP_FREESTANDING);
  for (let f = 0; f < b.frames.length; f++) {
    if (b.frameDown[f]) continue;
    out(frameCapacity(b, f), CP.windward - CP.leeward + BLOCK_CP.bareFrame);
    if (!b.anchorDown[f]) into(b.capAnchor[f]! + t.roofDead, -CP.roofAverage + CPI_MAX + (CP.windward - CP.leeward) * anchorSpan(b));
  }
  if (!b.bracingDown) out(b.capBracing, CP.windward - CP.leeward);
  return { inside, outside };
}

/** The openings alone, for the screen. */
const noCp = () => 0;
let screenArea = new Float64Array(64);
let screenCp = new Float64Array(64);
/** Per-evaluation scratch (sized to the largest building seen). */
let sampleQ = new Float64Array(16);
let sampleHot = new Uint8Array(16);
let sampleCp = new Float64Array(64);
let openArea = new Float64Array(32);
let openCp = new Float64Array(32);
let cpi = new Float64Array(32);
let apc = new Float64Array(32);
/** Stories with half their lid or more gone: their walls stand in the open wind. */
let storyOpen = new Uint8Array(4);
/** Debris pushes on wall bays this evaluation (Pa), with the hardest hit on each. */
const pushed = new Map<number, { pa: number; by: BlockImpact }>();

function reserve(samples: number, rooms: number): void {
  if (sampleQ.length < samples) {
    sampleQ = new Float64Array(samples);
    sampleHot = new Uint8Array(samples);
    sampleCp = new Float64Array(samples * 4);
  }
  if (screenArea.length < rooms) {
    screenArea = new Float64Array(rooms);
    screenCp = new Float64Array(rooms);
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

/** How much the wind (m/s) may rise at any of its samples before anything of a typed building could fail with at most `apc` Pa between inside and
 *  outside (Spec 22 v1.19), from its calm screen, which holds for any direction. */
export function blockQuietRise(b: BlockBuilding, winds: Float64Array, apc: number): number {
  const q = Math.min(b.screen.inside - apc / K_WALL, b.screen.outside) * MARGIN;
  if (!(q > 0)) return 0;
  let most = 0;
  for (let i = 0; i < b.samples.length; i += 3) most = Math.max(most, winds[i]! ** 2 + winds[i + 1]! ** 2 + winds[i + 2]! ** 2);
  return Math.sqrt((2 * q) / AIR_DENSITY) - Math.sqrt(most);
}

/** Bring its rooms' inside pressures over the `steps` damage steps it wasn't looked at, as `ventHouse`. */
export function ventBlock(b: BlockBuilding, from: number, to: number, steps: number, dt: number): void {
  reserve(0, b.rooms);
  roomOpenings(b, noCp, screenArea, screenCp);
  for (let r = 0; r < b.rooms; r++) b.deficitIn[r] = deficitAfter(b.deficitIn[r]!, from, to, steps, dt, screenArea[r]! > 0 ? APC_TAU.breached : APC_TAU.sealed);
}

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
  if (b.rolledAt >= 0) b.impacts.length = 0; // hits on a body of its own are the rigid-body world's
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
    b.ownDod = Math.max(b.ownDod, blockDod(b));
    b.dod = Math.max(b.dod, b.ownDod);
  }
  return changed;
}

/** The blocks of a list as built, those of one building knowing each other (Spec 22 v1.7). */
export function createBlocks(specs: readonly BlockSpec[]): BlockBuilding[] {
  const blocks = specs.map((s) => createBlockBuilding(s));
  shareWalls(blocks);
  leanWalls(blocks);
  const groups = new Map<number, BlockBuilding[]>();
  for (const b of blocks) {
    if (b.group === undefined) continue;
    const g = groups.get(b.group);
    if (g) g.push(b);
    else groups.set(b.group, [b]);
  }
  for (const g of groups.values()) for (const b of g) b.members = g;
  return blocks;
}

/** Framed buildings side by side (Spec 22 v1.11): the wind never reaches a wall against the next one,
 *  and it has nowhere to fall. Their frames stay, so it holds for good. */
export function shareWalls(blocks: readonly BlockBuilding[]): void {
  const framed = blocks.filter((b) => BLOCK_TYPES[b.type].family === "framed" && !BLOCK_TYPES[b.type].onRoof);
  for (const b of framed)
    for (const o of framed) {
      if (o === b || Math.hypot(o.x - b.x, o.z - b.z) > (Math.hypot(b.width, b.depth) + Math.hypot(o.width, o.depth)) / 2 + PARTY_GAP) continue;
      let any = false;
      b.bays.forEach((w, i) => {
        const n = LOCAL_NORMALS[w.face]!;
        const c = bayCenter(b, w, w.y0 + b.storyHeight / 2);
        const at = blockToWorld(b, c.x + n.x * PARTY_GAP, c.y, c.z + n.z * PARTY_GAP);
        const l = worldToBlock(o, at.x, at.y, at.z);
        if (Math.abs(l.x) > o.width / 2 || Math.abs(l.z) > o.depth / 2 || l.y > o.height) return;
        b.capWall[i] = b.capGlass[i] = b.capVeneer[i] = b.capTrim[i] = Infinity;
        any = true;
      });
      if (any) b.screen = blockScreen(b);
    }
}

/** Old brick buildings side by side (Spec 22 v1.26): which of a neighbor's wall bays stand against each of a building's. */
export function leanWalls(blocks: readonly BlockBuilding[]): void {
  const brick = blocks.filter((b) => b.beside && BLOCK_TYPES[b.type].timber);
  for (const b of brick) {
    const near = brick.filter((o) => o !== b && Math.hypot(o.x - b.x, o.z - b.z) < (Math.hypot(b.width, b.depth) + Math.hypot(o.width, o.depth)) / 2 + PARTY_GAP);
    if (!near.length) continue;
    const leans = b.bays.map((w) => {
      if (!((w.inner ?? 0) & BAY.wall)) return null;
      const n = LOCAL_NORMALS[w.face]!;
      const found: { of: BlockBuilding; bay: number }[] = [];
      // (All along it: where a neighbor ends partway, the rest is an outside wall.)
      for (const k of [-0.45, -0.2, 0, 0.2, 0.45]) {
        const c = bayCenter(b, { face: w.face, u: w.u + k * w.len }, w.y0 + b.storyHeight / 2);
        const at = blockToWorld(b, c.x + n.x * PARTY_GAP, c.y, c.z + n.z * PARTY_GAP);
        const hit = near.flatMap((o) => {
          const l = worldToBlock(o, at.x, at.y, at.z);
          if (Math.abs(l.x) > o.width / 2 || Math.abs(l.z) > o.depth / 2 || l.y > o.height) return [];
          return [{ of: o, bay: bayAt(o, facing(b, o, w.face), l) }];
        })[0];
        if (!hit) return null;
        if (!found.some((f) => f.of === hit.of && f.bay === hit.bay)) found.push(hit);
      }
      return found;
    });
    if (leans.some(Boolean)) b.leans = leans;
  }
}

/** The face of `o` that looks back at `b`'s face `f` (they stand at right angles to each other or in line). */
function facing(b: BlockBuilding, o: BlockBuilding, f: number): number {
  const n = b.normals[f]!;
  let best = 0;
  for (let k = 1; k < 4; k++) if (o.normals[k]!.x * n.x + o.normals[k]!.z * n.z < o.normals[best]!.x * n.x + o.normals[best]!.z * n.z) best = k;
  return best;
}

/** Does the neighbor's wall keep the wind off this bay: it stands, with its own floor or roof on it? */
const sheltered = (b: BlockBuilding, i: number): boolean =>
  b.leans?.[i]?.every(({ of, bay }) => !(of.bayState[bay]! & BAY.wall) && !(of.cellState[of.bays[bay]!.cell]! & CELL.roof)) ?? false;

/** One rating for a building of several blocks (Spec 22 v1.7): the highest of theirs. */
export function rateBuilding(blocks: readonly BlockBuilding[]): number {
  let dod = 0;
  for (const b of blocks) dod = Math.max(dod, b.ownDod);
  for (const b of blocks)
    if (b.dod !== dod) {
      b.dod = dod;
      b.rev++;
    }
  return dod;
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

/** A loose bin folds up on its way, its wall having taken up `worn` J/kg (Spec 25). */
export function foldLoose(b: BlockBuilding, worn: number, vel: Vec3, time: number, onFail?: (rec: BlockFailure) => void): void {
  const capacity = b.capUnit.wreck;
  const mph = Math.hypot(vel.x, vel.y, vel.z) / MS_PER_MPH;
  b.lost.wreck++;
  b.rev++;
  noteLoss(b, "wreck", time, mph, worn, capacity);
  onFail?.({ part: "wreck", index: 0, time, load: worn, capacity, mph, wind: vel, sign: 1 });
}

/** One pass over the parts whose sample is hot, with the openings as they are; true if any fail. */
function evaluate(b: BlockBuilding, winds: Float64Array, time: number, onFail?: (rec: BlockFailure) => void): boolean {
  const t = BLOCK_TYPES[b.type];
  const metal = t.family === "metal";
  /** Its frame carries the floors, roof and façade: a part that goes takes nothing it held along. */
  const framed = t.family === "framed";
  /** Joists span from the front wall to the rear one, or from side to side: a line of cells stands or falls as one. */
  const span = !metal && !t.columns && !t.innerWalls;
  const across = !t.bearing.includes(1);
  const ring = b.bays.length / b.stories;
  const lid = b.nx * b.nz;
  const cps = roofCps(t);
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

  const loseSpire = (load: number, capacity: number, held?: BlockPart) => {
    if (!b.total.spire || b.spireDown) return;
    b.spireDown = true;
    fail("spire", 0, 0, load, capacity, 1, held);
  };
  const loseCell = (c: number, load: number, capacity: number, held?: BlockPart) => {
    const st = b.cellState[c]!;
    if (st & CELL.roof) return;
    const s = b.cells[c]!.sample;
    if (b.cells[c]!.story) {
      // A floor: what stands on it goes first.
      b.cellState[c] = held ? CELL_GONE & ~CELL.lifted : CELL_GONE;
      const over = c - lid;
      const first = b.cells[over]!.story * ring;
      for (let i = first; i < first + ring; i++) if (b.bays[i]!.cell === over) loseBay(i, load, capacity, -1, "floor");
      loseCell(over, load, capacity, "floor");
      fail("floor", c, s, load, capacity, held ? -1 : 1, held);
      shook = true;
      if (span && across) for (let k = c - (c % b.nx), end = k + b.nx; k < end; k++) loseCell(k, load, capacity, "floor");
      return;
    }
    loseSpire(load, capacity, "roof");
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
    if (span && across) for (let k = c - (c % b.nx), end = k + b.nx; k < end; k++) loseCell(k, load, capacity, part);
    else if (span) for (let k = c % b.nx; k < lid; k += b.nx) loseCell(k, load, capacity, part);
  };
  /** A door goes as one, however many bays it is in. */
  const loseDoor = (i: number, load: number, capacity: number, sign: number, held?: BlockPart) => {
    const w = b.bays[i]!;
    for (const k of w.gate?.bays ?? [i]) b.bayState[k]! |= BAY.door;
    fail("door", leadOf(w, i), w.sample, load, capacity, sign, held);
  };
  const loseBay = (i: number, load: number, capacity: number, sign: number, held?: BlockPart) => {
    const st = b.bayState[i]!;
    if (st & BAY.wall) return;
    const w = b.bays[i]!;
    const part = bayPart(b, i);
    // The bay above stands on this one.
    if (w.story && !framed) loseBay(i - ring, load, capacity, -1, part);
    const inner = w.inner ?? 0;
    if (b.total.veneer && !((st | inner) & BAY.veneer)) fail("veneer", i, w.sample, load, capacity, sign, part);
    if (w.glass && !(st & BAY.glass)) fail("glass", i, w.sample, load, capacity, sign, part);
    if (w.door && !(st & BAY.door)) loseDoor(i, load, capacity, sign, part);
    if (b.total.parapet && !w.story && !noParapet(w, st)) fail("parapet", i, w.sample, load, capacity, sign, part);
    if (b.total.trim && !w.story && !((st | inner) & BAY.trim)) fail("trim", i, w.sample, load, capacity, sign, part);
    if (w.canopy && !(st & BAY.canopy)) fail("canopy", i, w.sample, load, capacity, sign, part);
    b.bayState[i] = BAY_GONE;
    fail(part, i, w.sample, load, capacity, sign, held);
    shook = true;
    if (w.bearing) loseCell(w.cell, load, capacity, part);
  };
  const perStory = b.crossWalls.length / b.stories;
  const loseCross = (i: number, load: number, capacity: number, held?: BlockPart) => {
    if (b.crossDown[i]) return;
    b.crossDown[i] = 1;
    shook = true;
    if (b.crossWalls[i]!.story && !framed) loseCross(i - perStory, load, capacity, "crossWall");
    fail("crossWall", i, b.crossWalls[i]!.sample, load, capacity, 1, held);
  };

  if (t.round) {
    // One thing at a time: what goes changes the loads on the rest.
    const wind = { x: winds[0]!, z: winds[2]! };
    let [hit, push] = [-1, 0];
    for (const [i, p] of pushed) if (p.pa > push) [hit, push] = [i, p.pa];
    for (const { part, check } of roundChecks(b)) {
      // (As it first comes down: later it lies where another wind blows.)
      if (part === "wreck" && (time - b.rolledAt < ROUND.fallTime || time - b.rolledAt > ROUND.fallTime + 1)) return false;
      // (A hit pushes on the wall as the wind does.)
      const by = part === "buckle" ? push : 0;
      const load = sampleQ[0]! * check.load + by;
      if (load <= check.capacity) continue;
      hitBy = by ? pushed.get(hit)!.by.missile : undefined;
      if (part === "roof") {
        b.cellState[0] = CELL_GONE;
        b.roofDown = b.roofLifted = 1;
      } else if (part === "buckle") {
        // It caves in on the side the wind blows on, or where it was hit.
        const n = LOCAL_NORMALS[b.bays[Math.max(0, hit)]!.face]!;
        const x = -(wind.x * b.normals[0]!.x + wind.z * b.normals[0]!.z);
        const z = -(wind.x * b.normals[1]!.x + wind.z * b.normals[1]!.z);
        b.dent = by > load / 2 ? sideAt(n.x, n.z) : sideAt(x, z);
      } else if (part === "roll") b.rolledAt = time;
      else if (part === "wall" || part === "foot") {
        // The empty levels, or the full ones under them.
        const full = fullFrom(b) * 4;
        // (The cap comes down with what it stands on.)
        if (!(b.cellState[0]! & CELL.roof)) {
          b.cellState[0] = CELL_GONE & ~CELL.lifted;
          b.roofDown = 1;
          fail("roof", 0, 0, load, check.capacity, -1, part);
        }
        for (let i = part === "wall" ? 0 : full; i < (part === "wall" ? full : b.bays.length); i++) b.bayState[i] = BAY_GONE;
      }
      fail(part, 0, 0, load, check.capacity, 1);
      hitBy = undefined;
      return true;
    }
    return false;
  }

  if (t.unit) {
    // First as one body: off its piers, over, and then apart as it lands.
    const q = sampleQ[0]!;
    const across = acrossCos(b, winds, 0);
    const along = alongCos(b, winds, 0);
    if (b.rolledAt >= 0) {
      if (time - b.rolledAt < UNIT.fallTime) return false;
      const next = !b.lost.shell ? "shell" : !b.lost.chassis ? "chassis" : !b.lost.wreck ? "wreck" : null;
      if (!next) return false;
      const m = unitBreakup(b, q, across, b.capUnit[next]);
      if (m.load > m.capacity) fail(next, 0, 0, m.load, m.capacity, 1);
      return failed;
    }
    /** Its skirting and porch stay behind. */
    const leave = (held: BlockPart) => {
      b.bays.forEach((w, i) => {
        const st = b.bayState[i]!;
        b.bayState[i]! |= BAY.trim | BAY.canopy;
        if (held === "roll" && !(st & BAY.trim)) fail("trim", i, 0, 0, 0, -1, held);
        if (w.canopy && !(st & BAY.canopy)) fail("canopy", i, 0, 0, 0, -1, held);
      });
    };
    if (sampleHot[0]) {
      if (!b.shift) {
        const m = unitSlide(b, q, across, along);
        if (m.load > m.capacity) {
          const v = Math.hypot(winds[0]!, winds[2]!) || 1;
          b.shift = { x: (winds[0]! / v) * UNIT.slide, z: (winds[2]! / v) * UNIT.slide };
          fail("slide", 0, 0, m.load, m.capacity, 1);
          b.bays.forEach((w, i) => {
            if (!w.canopy || b.bayState[i]! & BAY.canopy) return;
            b.bayState[i]! |= BAY.canopy;
            fail("canopy", i, 0, m.load, m.capacity, -1, "slide");
          });
        }
      }
      const m = unitRoll(b, q, across);
      if (m.load > m.capacity) {
        b.rolledAt = time;
        // A bare floor has nothing more to shed on it.
        if (unitBare(b)) b.lost.shell = 1;
        fail("roll", 0, 0, m.load, m.capacity, 1);
        leave("roll");
        return true;
      }
    }
  }

  // Loads come from the openings and roof as they were at the start of the pass; what falls with
  // a part goes at once.
  if (storyOpen.length < b.stories) storyOpen = new Uint8Array(b.stories);
  for (let k = 0; k < b.stories; k++) {
    let gone = 0;
    for (let c = k * lid; c < (k + 1) * lid; c++) if (b.cellState[c]! & CELL.roof) gone++;
    storyOpen[k] = gone > 0 && gone * 2 >= lid ? 1 : 0;
  }
  for (let i = 0; i < b.bays.length; i++) {
    const w = b.bays[i]!;
    const s = w.sample;
    const push = pushed.size ? pushed.get(i) : undefined;
    if (!sampleHot[s] && !push) continue;
    const st = b.bayState[i]!;
    if (st === BAY_GONE) continue;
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
    if (b.total.veneer && !(st & BAY.veneer) && !calm) {
      const load = q * (w.end ? BLOCK_CP.veneerEnd : BLOCK_CP.veneer);
      if (load > b.capVeneer[i]!) {
        b.bayState[i]! |= BAY.veneer;
        fail("veneer", i, s, load, b.capVeneer[i]!, -1);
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
    const lee = sheltered(b, i);
    const net = (lee ? 0 : wallNet(q, cp, cpi[w.room]!, apc[w.room]!)) + (push ? push.pa : 0);
    hitBy = push ? push.by.missile : undefined;
    const load = Math.abs(net);
    if (w.glass && !(st & BAY.glass) && load > b.capGlass[i]!) {
      b.bayState[i]! |= BAY.glass;
      fail("glass", i, s, load, b.capGlass[i]!, net > 0 ? 1 : -1);
    }
    // (A wide one by the load at its first bay, or where debris pushes on it.)
    if (w.door && !(st & BAY.door) && load > b.capDoor[i]! && (push || leadOf(w, i) === i)) loseDoor(i, load, b.capDoor[i]!, net > 0 ? 1 : -1);
    let p = net;
    if (storyOpen[w.story] && !lee) {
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

  const lids = lidsAtRisk(b);
  for (let c = 0; c < lids; c++) {
    const cell = b.cells[c]!;
    const s = cell.sample;
    if (!sampleHot[s]) continue;
    const st = b.cellState[c]!;
    if (st & CELL.roof) continue;
    const q = sampleQ[s]!;
    const ci = cpi[cell.room]!;
    const pa = apc[cell.room]!;
    if (cell.story) {
      if (!floorOpen(b, c)) continue;
      const load = roofUplift(q, BLOCK_CP.roof[cell.zone]!, ci, pa, t.floorDead!);
      const cap = cellCapacity(b, c);
      if (load > cap) loseCell(c, load, cap);
      continue;
    }
    if (underSpire(b, 0)) continue;
    if (!(st & CELL.deck)) {
      if (b.total.cover && !(st & CELL.cover)) {
        const load = roofUplift(q, cps.cover[cell.zone]!, ci, pa, 0);
        if (load > b.capCover[c]!) {
          b.cellState[c]! |= CELL.cover;
          fail("cover", c, s, load, b.capCover[c]!, 1);
        }
      }
      const load = roofUplift(q, cps.deck[cell.zone]!, ci, pa, t.deckDead);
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
    const load = roofUplift(q, cps.roof[cell.zone]!, ci, pa, t.roofDead);
    const cap = cellCapacity(b, c);
    if (load > cap) loseCell(c, load, cap);
  }

  if (b.total.spire && !b.spireDown && sampleHot[0]) {
    const load = sampleQ[0]! * BLOCK_CP.spire;
    if (load > b.capSpire) loseSpire(load, b.capSpire);
  }

  for (let i = 0; i < b.crossWalls.length; i++) {
    const w = b.crossWalls[i]!;
    if (b.crossDown[i] || !sampleHot[w.sample] || (!framed && !crossFree(b, i))) continue;
    // Inside a framed building, only the wind its story's holes let in.
    const load = freeStanding(sampleQ[w.sample]!, alongCos(b, winds, w.sample)) * (framed ? openShare(b, openArea[w.story]!) : 1);
    if (load > b.capCross[i]!) loseCross(i, load, b.capCross[i]!);
  }
  // …and one with no floor left on either side of its foot.
  if (shook && b.stories > 1 && !framed)
    b.crossWalls.forEach((w, i) => {
      if (b.crossDown[i] || w.story === b.stories - 1) return;
      const floor = (w.story + 1) * lid;
      for (let iz = 0; iz < b.nz; iz++) for (const col of [w.left, w.right]) if (!(b.cellState[floor + iz * b.nx + col]! & CELL.roof)) return;
      loseCross(i, 0, 0, "floor");
    });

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
  if (framed && !b.frameDown[0]) {
    // Its base shear against its yield; summed only when the strongest wind on it could reach that.
    let s = 0;
    for (let i = 1; i < b.samples.length / 3; i++) if (sampleQ[i]! > sampleQ[s]!) s = i;
    if (sampleQ[s]! * SHEAR_MAX > b.capFrame[0]!) {
      const load = Math.max(...frameShear(b, sampleQ, (k, face) => faceCos(b, winds, k, face)));
      if (load > b.capFrame[0]!) {
        b.frameDown[0] = 1;
        fail("frame", 0, s, load, b.capFrame[0]!, 1);
      }
    }
  }
  // A patch of roof the walls no longer brace sways over and comes down whole (Spec 22 v1.3).
  if (shook && !metal && !framed && (b.stories > 1 || b.roofDown < lid)) for (const c of unbracedRoof(b)) loseCell(c, 0, 0, "wall");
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

/** Cosine of the wind against a face's outward normal: below 0, it blows on it. */
export function faceCos(b: Pick<BlockBuilding, "normals">, winds: Float64Array, s: number, face: number): number {
  const x = winds[s * 3]!;
  const z = winds[s * 3 + 2]!;
  const m = Math.hypot(x, z);
  const n = b.normals[face]!;
  return m > 1e-9 ? (x * n.x + z * n.z) / m : 0;
}

type DodState = Pick<BlockBuilding, "type" | "stories" | "nx" | "nz" | "bays" | "cells" | "crossWalls" | "frames" | "total" | "lost" | "bayState" | "cellState" | "crossDown" | "roofDown" | "roofLifted">;

/** The section (third of the length) a roof column is in. */
export const sectionOf = (nx: number, ix: number): number => Math.floor((ix * DAMAGE_SECTIONS) / nx);

/** The lost share a rule measures (0–1) over the whole building, or null if it has no such part. */
function lostShare(b: DodState, of: DamageMeasure): number | null {
  const lid = b.total.roof || b.total.purlin || b.nx * b.nz;
  if (of === "roofDown") return b.roofDown / lid;
  if (of === "roofLifted") return b.roofLifted / lid;
  if (of === "topCross") {
    const n = b.crossWalls.length / b.stories;
    let k = 0;
    for (let i = 0; i < n; i++) k += b.crossDown[i]!;
    return n ? k / n : null;
  }
  if (of === "topWall" || of === "topTwoWalls") {
    const n = (b.bays.length / b.stories) * Math.min(b.stories, of === "topWall" ? 1 : 2);
    let k = 0;
    for (let i = 0; i < n; i++) if (b.bayState[i]! & BAY.wall) k++;
    return k / n;
  }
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
      if (c.story || c.covered || sectionOf(b.nx, c.ix) !== s) return;
      n++;
      if (b.cellState[i]! & bit) k++;
    });
  } else if (of === "crossWall" || of === "topCross") {
    b.crossWalls.forEach((w, i) => {
      if (of === "topCross" && w.story) return;
      if (sectionOf(b.nx, w.left) !== s || sectionOf(b.nx, w.right) !== s) return;
      n++;
      k += b.crossDown[i]!;
    });
  } else if (of === "anyWall" || of === "wall" || of === "endWall" || of === "topWall" || of === "topTwoWalls") {
    b.bays.forEach((w, i) => {
      if (sectionOf(b.nx, b.cells[w.cell]!.ix) !== s) return;
      if ((of === "topWall" && w.story > 0) || (of === "topTwoWalls" && w.story > 1)) return;
      if ((of === "wall" || of === "endWall") && (w.face % 2 === 0 && b.total.endWall > 0) !== (of === "endWall")) return;
      n++;
      if (b.bayState[i]! & BAY.wall) k++;
    });
  } else return lostShare(b, of);
  return n ? k / n : null;
}

/** Does a rule hold? A part the building (or section) doesn't have can't hold the others back. */
function ruleHolds(b: DodState, rule: DamageRule): boolean {
  if (rule.minStories && b.stories < rule.minStories) return false;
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
  if (isRound(b)) return roundDod(b);
  const rows = DOD_RULES[b.type];
  for (let d = rows.length; d > 0; d--) if (rows[d - 1]!.some((r) => ruleHolds(b, r))) return d;
  return 0;
}
