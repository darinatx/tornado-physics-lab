/**
 * The debris a typed building's failed part becomes (Spec 22, Debris): its mass, in pieces of the
 * size it had (roof sections, lapped sheets, wall slabs, frame members), or for loose small stuff as a
 * few pieces standing for the real ones.
 */
import { GRAVITY } from "../../config/atmosphere";
import { BLOCK_MASS, BLOCK_TYPES } from "../../config/blockTypes";
import { compact, DEBRIS_COLORS, DEBRIS_KINDS, rod, sheet } from "../../config/debris";
import type { DebrisKind, DebrisKindDef } from "../../config/debris";
import { FARMS } from "../../config/farms";
import { faceTangent, LOCAL_NORMALS } from "../damage/layout";
import type { Vec3 } from "../math/vec";
import { bayCenter } from "./layout";
import { bayOpening, FLOOR_T } from "./contact";
import { bodyMid, fillY, fullFrom, isRound, looseBody, roundMass, roundRoofMass, roundWallMass } from "./round";
import { BAY, CELL } from "./types";
import { unitBox, unitFloorBox, unitWeights } from "./unit";
import type { BlockBuilding, BlockFailure } from "./types";

export interface BlockPiece {
  kind: DebrisKind;
  def: DebrisKindDef;
  represents: number;
  color: number;
  /** Local position, and axes: along its length and through its thickness (null: tumbled). */
  pos: Vec3;
  along: Vec3 | null;
  normal: Vec3 | null;
  /** Torn off upward by the wind: it leaves moving. */
  lifted: boolean;
  /** Tips over about its base toward `d` (its height `h`); `over`: as a part of something that tall that goes over as one, its middle this far over the foot of it. */
  topple?: { d: Vec3; h: number; over?: number };
  /** The mobile home itself, or what is left of it: the body the next break-up is of. */
  unit?: true;
}

/** Wall colors as drawn (under brick or stucco: a mall's and a hospital's yellow sheathing). */
export const BLOCK_WALL_COLOR: Record<BlockBuilding["type"], number> = {
  stripMall: 0xcdb99a, bigBox: 0xc9c3b6, warehouse: 0xd3d2cd, metalBuilding: 0x9fb0bb,
  singleWide: 0xd9dcd6, doubleWide: 0xcfd6d2, apartments: 0xc2b59b, schoolWing: 0xb9b2a4, schoolGym: 0xb9b2a4, churchNave: 0xa9563f, churchSteeple: 0xa9563f,
  lowRise: 0xa35f48, midRise: 0xc4bcae, highRise: 0x5f7484, hospitalMain: 0xbfa65e, hospitalWing: 0xbfa65e, highWing: 0xb9b2a4, highGym: 0xb9b2a4, auditorium: 0xb9b2a4, mallHall: 0xbfa65e, mallAnchor: 0xbfa65e, penthouse: 0x9aa3a8, oldBrick: 0x8c4a38,
  barn: FARMS.colors.barn[0], machineShed: FARMS.colors.machine[0], farmBin: FARMS.colors.bin, commercialBin: FARMS.colors.bin, towerSilo: FARMS.colors.silo[0],
};

/** Homes and apartments aren't all one color: a few, by building. */
const WALL_COLORS: Partial<Record<BlockBuilding["type"], readonly number[]>> = {
  singleWide: [0xe3e1d8, 0xc9d3cf, 0xd8c9ad, 0xb7c4cf, 0xcfd0b8, 0xd9d4cb],
  doubleWide: [0xd9d4c4, 0xbfcbd2, 0xc7cdb4, 0xd9cdb9],
  apartments: [0xc2b59b, 0xb8a58c, 0xa9b0ab, 0xc9bfae],
  // Reds and browns, a buff one, and some painted long ago.
  oldBrick: [0x8c4a38, 0x7a3f33, 0x9d5b42, 0x6e4236, 0xb08a64, 0x94503c, 0xb9ab95, 0x83493a, 0x7f8a8c],
  lowRise: [0xa35f48, 0x8f4a3a, 0xc2a37e, 0xb9b0a2, 0x9b6a50, 0xd0c4ae, 0x7d5546],
  midRise: [0xc4bcae, 0xa6614c, 0x9fa8ac, 0xd3cbb9],
  highRise: [0x5f7484, 0x8a8f8e, 0x4e5f6b],
  barn: FARMS.colors.barn,
  machineShed: FARMS.colors.machine,
  towerSilo: FARMS.colors.silo,
};
export const blockWallColor = (b: Pick<BlockBuilding, "type" | "id">): number => {
  const list = WALL_COLORS[b.type];
  return list ? list[b.id % list.length]! : BLOCK_WALL_COLOR[b.type];
};

/** Light single-ply membrane, or a metal building's roof panels. */
export const BLOCK_ROOF_COLOR: Record<BlockBuilding["type"], number> = {
  stripMall: 0xd8d6cf, bigBox: 0xe2e0da, warehouse: 0xdad8d2, metalBuilding: 0xb4bec4,
  singleWide: 0xb9bcbb, doubleWide: 0x6f6a66, apartments: 0x5f5a57, schoolWing: 0xd9d7d1, schoolGym: 0xd9d7d1, churchNave: 0x4c4d52, churchSteeple: 0x4c4d52,
  lowRise: 0xc9c6be, midRise: 0xc2c0b9, highRise: 0xb7b6b1, hospitalMain: 0xd2d0c9, hospitalWing: 0xd2d0c9, highWing: 0xd9d7d1, highGym: 0xd9d7d1, auditorium: 0xd9d7d1, mallHall: 0xdedcd5, mallAnchor: 0xdedcd5, penthouse: 0xbdbcb7, oldBrick: 0x6d6963,
  barn: FARMS.colors.barnRoof[0], machineShed: FARMS.colors.machineRoof[0], farmBin: FARMS.colors.binRoof, commercialBin: FARMS.colors.binRoof, towerSilo: FARMS.colors.siloCap[0],
};
const ROOF_COLORS: Partial<Record<BlockBuilding["type"], readonly number[]>> = { barn: FARMS.colors.barnRoof, machineShed: FARMS.colors.machineRoof, towerSilo: FARMS.colors.siloCap };
export const blockRoofColor = (b: Pick<BlockBuilding, "type" | "id">): number => {
  const list = ROOF_COLORS[b.type];
  return list ? list[b.id % list.length]! : BLOCK_ROOF_COLOR[b.type];
};

/** Joists (purlins) drawn across an open roof cell, and released when they go. */
export const OPEN_JOISTS = 3;

/** Sections a roof cell or a metal wall bay breaks into (Spec 22, decision 9). */
const SECTIONS = 2;
/** Lengths of wood-framed wall between units hold together over this many heights (its top and
 *  bottom plates run through); a floor drops a bay at a time (Spec 22, decision 16). */
const PLATED = 2.5;
/** Cells smaller than this come off whole (m²): a mobile home's, a steeple's. */
const WHOLE = 12;
/** Lengths a frame's rafter breaks into: its bolted splices. */
const RAFTERS = 4;
/** Kept between a section and its neighbors' (m), so none is made touching what still stands. */
const GAP = 0.1;
/** Kept between a wall that comes off and what still stands beside it (m). */
const CLEAR = 0.02;
/** A room's height, and what of `len` lies between walls, for a piece that has to fall inside (m;
 *  Spec 22 v1.11). */
const roomHeight = (b: BlockBuilding): number => b.storyHeight - FLOOR_T - GAP;
const between = (b: BlockBuilding, len: number): number => len - BLOCK_TYPES[b.type].wallThickness - 2 * CLEAR;
/** A length less that gap (a small piece's is less, so it keeps its size). */
const less = (len: number): number => len - Math.min(GAP, 0.04 * len);
/** Thicknesses (m): roof structure with its deck (a farm building's: rafters and sheet), lapped sheets, and the covering on them. */
const THICK = { roof: 0.3, farm: 0.18, sheets: 0.05, cover: 0.06 } as const;

const UP: Vec3 = { x: 0, y: 1, z: 0 };

/** Roofs of wood sheathing under shingles, on wood trusses. */
const woodRoof = (b: Pick<BlockBuilding, "type">): boolean => {
  const t = BLOCK_TYPES[b.type];
  return t.walls === "wood" || !!t.pitch || !!t.spire || !!t.timber;
};
/** (A farm building's panels are all there is over its purlins.) */
const deckMass = (b: BlockBuilding): number => (BLOCK_TYPES[b.type].farm ? BLOCK_TYPES[b.type].deckDead / GRAVITY : woodRoof(b) ? BLOCK_MASS.osb : BLOCK_MASS.deck);

/** What a mobile home weighs as one body (kg): its floor and every part still on it. */
export function unitMass(b: BlockBuilding): number {
  let m = unitWeights(b).floor / GRAVITY;
  b.bays.forEach((_, i) => (m += b.bayState[i]! & BAY.wall ? 0 : blockPartMass(b, "wall", i) + (b.bayState[i]! & BAY.glass ? 0 : blockPartMass(b, "glass", i))));
  b.cells.forEach((_, c) => {
    const st = b.cellState[c]!;
    if (st & CELL.roof) return;
    m += blockPartMass(b, "roof", c) + (st & CELL.deck ? 0 : blockPartMass(b, "deck", c) + (st & CELL.cover ? 0 : blockPartMass(b, "cover", c)));
  });
  return m;
}

/** Mass of a part (kg). The parts of a building add up to its dead loads; anchorage, bracing and a
 *  slide release nothing, and a rolled unit's break-ups nothing new. */
export function blockPartMass(b: BlockBuilding, part: BlockFailure["part"], index: number): number {
  if (isRound(b)) return roundPartMass(b, part);
  const t = BLOCK_TYPES[b.type];
  const cell = (b.width / b.nx) * (b.depth / b.nz);
  const roof = (t.roofDead - t.deckDead) / GRAVITY;
  const w = b.bays[index];
  const solid = () => (t.wallWeight / GRAVITY) * (w!.area - w!.glassArea - w!.doorArea);
  switch (part) {
    case "trim": return BLOCK_MASS.trim * w!.len;
    case "cover": return (t.deckDead / GRAVITY - deckMass(b)) * cell;
    case "deck": return deckMass(b) * cell;
    case "glass": return BLOCK_MASS.glass * w!.glassArea;
    case "door": return BLOCK_MASS.door * (w!.gate ? w!.gate.size.width * w!.gate.size.height : w!.doorArea);
    case "parapet": return (t.parapetWeight / GRAVITY) * t.parapet * w!.len;
    case "canopy": return BLOCK_MASS.canopy * t.canopy * w!.len;
    case "hvac": return b.cells[index]!.hvacMass;
    case "roof": return roof * cell;
    case "wall":
    case "endWall": return solid();
    case "crossWall": return ((t.partition ?? t.wallWeight) / GRAVITY) * b.depth * b.storyHeight;
    case "veneer": return (t.veneerWeight! / GRAVITY) * (w!.area - w!.glassArea - w!.doorArea);
    case "floor": return (t.floorDead! / GRAVITY) * cell;
    case "spire": return t.spire!.mass;
    case "roll": return unitMass(b);
    case "panel": return index < b.bays.length ? solid() : (t.deckDead / GRAVITY) * cell;
    case "purlin": return BLOCK_MASS.purlin * cell;
    // Half of each bay beside it. (A framed building's sways and stays up.)
    case "frame": return !b.frames.length ? 0 : ((roof - BLOCK_MASS.purlin) * cell * b.nz * b.frames[index]!.cols.length) / 2;
    case "anchorage":
    case "bracing":
    case "slide":
    case "shell":
    case "chassis":
    case "buckle":
    case "foot":
    case "wreck": return 0;
  }
}

/** A bin's or silo's: its roof, a silo's empty and full parts, and a bin gone over with all it still has. */
function roundPartMass(b: BlockBuilding, part: BlockFailure["part"]): number {
  if (part === "roof") return roundRoofMass(b);
  if (part === "roll") return roundMass(b);
  if (part === "wall") return roundWallMass(b, b.height - fillY(b));
  return part === "foot" ? roundWallMass(b, fillY(b)) : 0;
}

/** Roof parts that leave in the piece of what held them, when they go with it. */
const inOnePiece = (b: BlockBuilding, rec: BlockFailure): boolean =>
  (rec.with === "roof" || rec.with === "purlin" || rec.with === "deck") && (rec.part === "cover" || rec.part === "deck" || (rec.part === "panel" && rec.index >= b.bays.length));

/** The pieces a failure releases, in the building's frame. */
export function blockPieces(b: BlockBuilding, rec: BlockFailure, rng: () => number): BlockPiece[] {
  if (inOnePiece(b, rec)) return [];
  if (isRound(b)) return roundPieces(b, rec, rng);
  if (rec.part === "roll" || rec.part === "shell" || rec.part === "chassis" || rec.part === "wreck") return unitPieces(b, rec);
  const own = blockPartMass(b, rec.part, rec.index);
  const mass = own + (rec.takes ?? []).reduce((m, part) => m + blockPartMass(b, part, part === "panel" ? b.bays.length + rec.index : cellOf(b, rec)), 0);
  if (mass <= 0) return [];
  const t = BLOCK_TYPES[b.type];
  const out: BlockPiece[] = [];
  const wallColor = blockWallColor(b);
  const share = (kind: DebrisKind, n: number, m: number, at: () => Vec3, along: Vec3 | null, normal: Vec3 | null, lifted: boolean, color = DEBRIS_COLORS[kind] ?? 0x999999) => {
    const def = DEBRIS_KINDS[kind];
    for (let i = 0; i < n; i++) out.push({ kind, def, represents: m / (n * def.mass), color, pos: at(), along, normal, lifted });
  };
  const spread = (half: number) => (rng() * 2 - 1) * half * 0.8;

  // Parts of a roof cell: just above where they were.
  const c = rec.part === "panel" ? b.cells[rec.index - b.bays.length] : rec.part === "cover" || rec.part === "deck" || rec.part === "roof" || rec.part === "purlin" || rec.part === "hvac" || rec.part === "floor" ? b.cells[rec.index] : undefined;
  if (c) {
    const lx = b.width / b.nx;
    const lz = b.depth / b.nz;
    const hx = lx / 2;
    const hz = lz / 2;
    const lifted = rec.sign > 0;
    const covered = rec.takes?.includes("cover") ?? false;
    const decked = rec.takes?.some((p) => p === "deck" || p === "panel") ?? false;
    const wood = woodRoof(b);
    const roof = covered || t.farm || b.type === "metalBuilding" ? blockRoofColor(b) : DEBRIS_COLORS[wood ? "osb" : "metalSheet"]!;
    const eave = c.y;
    // A pitched roof's cell lies on its slope: up it by `up` per m of plan, and longer than its plan.
    const rise = rec.part === "floor" ? 0 : b.rise / (b.depth / 2);
    const long = Math.hypot(1, rise);
    const slope = c.z > 0 ? 1 : -1;
    const top = (z: number) => eave + (rise ? b.rise - rise * Math.abs(z) : 0);
    const normal: Vec3 = rise ? { x: 0, y: 1 / long, z: (slope * rise) / long } : UP;
    const fore: Vec3 = rise ? { x: 0, y: (-slope * rise) / long, z: 1 / long } : { x: 0, y: 0, z: 1 };
    /** The cell in sections side by side along its longer side, each lying where it was: `off`
     *  above the roof's (or floor's) surface at its middle. */
    const sections = (kind: DebrisKind, label: string, thick: number, off: number, color = roof) => {
      const wide = lx >= lz;
      const n = lx * lz < WHOLE || kind === "floorSection" || t.timber ? 1 : SECTIONS;
      const step = (wide ? lx : lz) / n;
      const sx = wide ? step : lx;
      const sz = (wide ? lz : step) * long;
      const def = wide ? sheet(label, less(sz), less(sx), thick, mass / n) : sheet(label, less(sx), less(sz), thick, mass / n);
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5 - n / 2) * step;
        const z = c.z + (wide ? 0 : u);
        const d = off + thick / 2;
        out.push({ kind, def, represents: 1, color, pos: { x: c.x + (wide ? u : 0), y: top(z) + d * normal.y, z: z + d * normal.z }, along: wide ? fore : { x: 1, y: 0, z: 0 }, normal, lifted });
      }
    };
    const along = b.width / b.nx >= b.depth / b.nz ? { x: 1, y: 0, z: 0 } : fore;
    const over = (y: number) => () => {
      const x = c.x + spread(hx);
      const z = c.z + spread(hz);
      return { x, y: top(z) + y, z };
    };
    if (rec.part === "floor") sections("floorSection", "Floor section", FLOOR_T, -FLOOR_T, DEBRIS_COLORS.floorSection);
    else if (rec.part === "cover") share(wood ? "shingle" : "insulationBoard", 4, mass, over(0.25), along, normal, lifted, ...(wood ? [blockRoofColor(b)] : []));
    else if (rec.part === "deck" || rec.part === "panel") sections(wood && !t.farm ? "deckSheet" : "metalSheet", rec.part === "deck" && !t.farm ? "Roof deck section" : "Metal roof panels", THICK.sheets + (covered ? THICK.cover : 0), 0.05);
    else if (rec.part === "hvac") {
      const k = DEBRIS_KINDS.rooftopUnit;
      const def = compact(k.label, k.dims[0], k.dims[1], k.dims[2], mass);
      out.push({ kind: "rooftopUnit", def, represents: 1, color: DEBRIS_COLORS.rooftopUnit!, pos: { x: c.x, y: b.height + k.dims[2] / 2 + 0.1, z: c.z }, along: { x: 1, y: 0, z: 0 }, normal: UP, lifted: false });
    } else if (decked) sections("roofPanel", "Roof section", t.farm ? THICK.farm : THICK.roof, t.farm ? -THICK.farm : -THICK.roof);
    else if (t.timber) {
      // Bare joists from side wall to side wall.
      const def = rod("Wooden joist", less(lx), 0.3, 0.05, mass / OPEN_JOISTS);
      for (let k = 0; k < OPEN_JOISTS; k++) out.push({ kind: "rafter", def, represents: 1, color: DEBRIS_COLORS.rafter!, pos: { x: c.x, y: eave - 0.15, z: c.z + ((k + 0.5) / OPEN_JOISTS - 0.5) * lz }, along: { x: 1, y: 0, z: 0 }, normal, lifted });
    } else {
      // Bare joists or trusses front to back; a metal building's purlins along it, over the frames.
      const metal = b.frames.length > 0;
      const len = metal ? lx : lz * long;
      const k0 = wood ? DEBRIS_KINDS.truss : DEBRIS_KINDS.joist;
      const def = wood ? rod(k0.label, len, 0.5, 0.04, (k0.mass / k0.dims[0]) * len) : rod(metal ? "Steel purlin" : "Steel joist", len, 0.2, 0.1, (k0.mass / k0.dims[0]) * len);
      for (let k = 0; k < OPEN_JOISTS; k++) {
        const f = (k + 0.5) / OPEN_JOISTS - 0.5;
        const z = c.z + (metal ? f * lz : 0);
        out.push({ kind: wood ? "truss" : "joist", def, represents: mass / (OPEN_JOISTS * def.mass), color: DEBRIS_COLORS[wood ? "truss" : "joist"]!, pos: { x: c.x + (metal ? 0 : f * lx), y: top(z) - 0.1, z }, along: metal ? { x: 1, y: 0, z: 0 } : fore, normal, lifted });
      }
    }
    return out;
  }

  if (rec.part === "spire") {
    // It goes over as one, with the wind.
    const s = t.spire!;
    const def = { ...compact(DEBRIS_KINDS.spire.label, s.height, SPIRE_BODY * s.width, SPIRE_BODY * s.width, mass), bulky: true as const };
    const d = localWind(b, rec.wind);
    out.push({ kind: "spire", def, represents: 1, color: blockRoofColor(b), pos: { x: 0, y: b.height + s.height / 2 + 0.05, z: 0 }, along: UP, normal: { x: 1, y: 0, z: 0 }, lifted: false, topple: { d, h: s.height } });
    return out;
  }

  if (rec.part === "crossWall") {
    const w = b.crossWalls[rec.index]!;
    // It falls with the wind along the building, in lengths of about its height; a wood one's plates
    // hold longer lengths together.
    const h = roomHeight(b);
    const light = t.walls === "wood" || !!t.partition;
    const n = Math.max(1, Math.round(b.depth / (b.storyHeight * (light ? PLATED : 1))));
    const cos = Math.cos(b.yaw);
    const sin = Math.sin(b.yaw);
    const d = rec.wind.x * cos - rec.wind.z * sin < 0 ? -1 : 1;
    const room = between(b, b.depth);
    const len = room / n;
    const def = sheet(t.partition ? "Inside wall section" : WALL_LABEL[t.walls], len - CLEAR, h, t.partition ? PARTITION_T : t.wallThickness, mass / n);
    for (let i = 0; i < n; i++)
      out.push({ kind: "wallPanel", def, represents: 1, color: light ? 0xe6e1d6 : DEBRIS_COLORS.block!, pos: { x: w.x, y: w.y0 + h / 2 + 0.02, z: (i + 0.5) * len - room / 2 }, along: { x: 0, y: 0, z: 1 }, normal: { x: d, y: 0, z: 0 }, lifted: false, topple: { d: { x: d, y: 0, z: 0 }, h } });
    return out;
  }
  if (rec.part === "frame") {
    // Its columns and rafter lengths, swaying over with the wind across the building.
    const f = b.frames[rec.index]!;
    const perM = mass / (b.depth + 2 * b.height);
    const d = { x: 0, y: 0, z: rec.wind.x * Math.sin(b.yaw) + rec.wind.z * Math.cos(b.yaw) < 0 ? -1 : 1 };
    const x = Math.max(-b.width / 2 + 0.3, Math.min(b.width / 2 - 0.3, f.x));
    const member = (label: string, len: number, pos: Vec3, along: Vec3) =>
      out.push({ kind: "joist", def: rod(label, len - GAP, 0.35, 0.2, perM * len), represents: 1, color: FRAME_COLOR, pos, along, normal: { x: 1, y: 0, z: 0 }, lifted: false, topple: { d, h: b.height } });
    for (const s of [-1, 1]) member("Steel column", b.height, { x, y: b.height / 2 + 0.02, z: s * (b.depth / 2 - 0.35) }, UP);
    const len = b.depth / RAFTERS;
    for (let i = 0; i < RAFTERS; i++) member("Steel rafter", len, { x, y: b.height - 0.4, z: (i + 0.5) * len - b.depth / 2 }, { x: 0, y: 0, z: 1 });
    return out;
  }

  // Parts of a wall bay: just outside it.
  const w = b.bays[rec.index]!;
  const nl = LOCAL_NORMALS[w.face]!;
  const tl = faceTangent(w.face);
  const n: Vec3 = { x: nl.x, y: 0, z: nl.z };
  const along: Vec3 = { x: tl.x, y: 0, z: tl.z };
  const at = (u: number, y: number, off: number): Vec3 => {
    const p = bayCenter(b, w, y);
    return { x: p.x + tl.x * u + nl.x * off, y, z: p.z + tl.z * u + nl.z * off };
  };
  /** Pushed in, or another block stands behind it (Spec 22 v1.25). */
  const inward = rec.sign > 0 || !!((w.inner ?? 0) & BAY.wall);
  const o = bayOpening(b, rec.index);
  switch (rec.part) {
    case "trim":
      // (A mobile home's is its skirting.)
      share("flashing", 1, mass, () => at(spread(w.len / 2), t.unit ? b.floorY / 2 : b.height + t.parapet, 0.15), along, n, true, ...(t.farm ? [farmTrim(b)] : []));
      break;
    case "glass":
      share("glass", 2, mass, () => at(spread(o!.half), o!.y0 + rng() * (o!.y1 - o!.y0), 0.1), along, n, false);
      break;
    case "parapet": {
      const d = inward ? -1 : 1;
      // (Of old brick it falls to bits.)
      if (t.timber) {
        share("brick", 4, mass, () => at(spread(w.len / 2), b.height + rng() * t.parapet, d * (t.wallThickness / 2 + 0.15)), along, n, false, wallColor);
        break;
      }
      const def = sheet("Parapet section", d < 0 ? between(b, w.len) : less(w.len), t.parapet, t.wallThickness, mass);
      out.push({ kind: "wallPanel", def, represents: 1, color: wallColor, pos: at(0, b.height + t.parapet / 2 + 0.02, d * (t.wallThickness + CLEAR)), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h: t.parapet } });
      break;
    }
    case "veneer":
      share("brick", 4, mass, () => at(spread(w.len / 2), w.y0 + rng() * b.storyHeight, 0.25), along, n, false, veneerColor(b));
      break;
    case "canopy": {
      const def = sheet(DEBRIS_KINDS.canopy.label, w.len, t.canopy, 0.2, mass);
      out.push({ kind: "canopy", def, represents: 1, color: DEBRIS_COLORS.canopy!, pos: at(0, canopyY(b), t.canopy / 2 + 0.05), along, normal: UP, lifted: rec.sign > 0 });
      break;
    }
    case "door": {
      if (w.gate) {
        // Its leaves, side by side in the middle of the face; it tips over like a wall.
        const { size } = w.gate;
        const d = inward ? -1 : 1;
        const k = gateLeaves(size);
        const h = Math.min(size.height, b.storyHeight - GAP);
        const step = size.width / k;
        const def = sheet("Barn door", less(step), h, 0.05, mass / k);
        for (let i = 0; i < k; i++)
          out.push({ kind: "garageDoor", def, represents: 1, color: gateColor(b), pos: at((i + 0.5 - k / 2) * step - w.u, h / 2 + 0.02, d * (t.wallThickness / 2 + 0.025 + CLEAR)), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h } });
        break;
      }
      const def = sheet(t.di === 15 || t.di === 16 ? "Exit door" : "Overhead door", t.door.width, t.door.height, 0.05, mass);
      const d = inward ? -1 : 1;
      out.push({ kind: "garageDoor", def, represents: 1, color: DEBRIS_COLORS.garagePanel!, pos: at(0, t.door.height / 2 + 0.02, d * (t.wallThickness / 2 + 0.025 + CLEAR)), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h: t.door.height } });
      break;
    }
    case "panel": {
      const step = w.len / SECTIONS;
      const d = inward ? -1 : 1;
      const h = d < 0 ? roomHeight(b) : b.height;
      const def = sheet("Metal wall panels", d < 0 ? between(b, step) : less(step), h, THICK.sheets, mass / SECTIONS);
      const off = d > 0 ? (t.wallThickness + THICK.sheets) / 2 + CLEAR : 0;
      for (let i = 0; i < SECTIONS; i++)
        out.push({ kind: "metalSheet", def, represents: 1, color: wallColor, pos: at((i + 0.5 - SECTIONS / 2) * step, h / 2 + 0.02, off), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h } });
      break;
    }
    default: {
      if (w.gate) {
        // The wall beside a wide door, and the strip over it.
        const d = inward ? -1 : 1;
        const off = d > 0 ? t.wallThickness + CLEAR : 0;
        const { from, to, size } = w.gate;
        const over = b.storyHeight - size.height;
        const perM2 = mass / (w.area - w.doorArea);
        const topple = (h: number) => ({ d: { x: d * n.x, y: 0, z: d * n.z }, h });
        const slab = (u0: number, u1: number, y0: number, y1: number) => {
          const [long, high] = [u1 - u0, y1 - y0];
          if (long < 0.02) return;
          const def = sheet(t.panelLabel ?? WALL_LABEL[t.walls], Math.max(0.1, long - 0.15), Math.max(0.1, high - 0.1), t.wallThickness, perM2 * long * high);
          out.push({ kind: "wallPanel", def, represents: 1, color: wallColor, pos: at((u0 + u1) / 2, w.y0 + (y0 + y1) / 2, off), along, normal: n, lifted: false, topple: topple(high) });
        };
        slab(-w.len / 2, from, 0, b.storyHeight);
        slab(to, w.len / 2, 0, b.storyHeight);
        slab(from, to, b.storyHeight - over, b.storyHeight);
        break;
      }
      // A length of wall or a tilt-up panel falls as one slab about its base, inward when it was
      // pushed in. It fits the room it falls in, or comes off outward from just outside the
      // building (v1.11): as large as its bay it stuck between what still stood around it.
      const d = inward ? -1 : 1;
      const h = d < 0 ? roomHeight(b) : b.storyHeight;
      const off = d > 0 ? t.wallThickness + CLEAR : 0;
      // (A curtain wall's comes off a panel at a time.)
      // (A farm building's long end walls come off a post spacing at a time.)
      const k = t.family === "framed" && t.walls === "metal" ? SECTIONS : t.farm ? Math.max(1, Math.round(w.len / t.bay)) : 1;
      const step = w.len / k;
      // (Old brick sheds its outer wythe, loose: lime mortar holds little together.)
      const loose = t.timber ? LOOSE_WYTHE : 0;
      if (loose) share("brick", 3, loose * mass, () => at(spread(w.len / 2), w.y0 + rng() * h, d < 0 ? -t.wallThickness - 0.15 : 0.15), along, n, false, wallColor);
      const def = sheet(t.panelLabel ?? WALL_LABEL[t.walls], d < 0 ? between(b, step) : less(step), h, (1 - loose) * t.wallThickness, ((1 - loose) * mass) / k);
      for (let i = 0; i < k; i++)
        out.push({ kind: "wallPanel", def, represents: 1, color: wallColor, pos: at((i + 0.5 - k / 2) * step, w.y0 + h / 2 + 0.02, off), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h } });
    }
  }
  return out;
}

/** A farm building's trim: pale on a barn, its roof's color on a shed. */
export const farmTrim = (b: Pick<BlockBuilding, "type" | "id">): number => (b.type === "barn" ? FARMS.colors.trim : blockRoofColor(b));
/** A farm building's wide door: one leaf, or two over 4.5 m; its color is the sheds' trim, or the barn's own. */
export const gateLeaves = (size: { readonly width: number }): number => (size.width > 4.5 ? 2 : 1);
export const gateColor = (b: Pick<BlockBuilding, "type" | "id">): number => (b.type === "barn" ? blockWallColor(b) : FARMS.colors.trim);

/** The share of an old brick wall that comes off it in loose pieces: one wythe of three. */
const LOOSE_WYTHE = 1 / 3;
const WALL_LABEL = { block: "Block wall section", concrete: "Concrete wall panel", metal: "Metal wall panels", wood: "Wood wall section" } as const;
/** Thickness of an inside wall of steel studs and gypsum board (m). */
export const PARTITION_T = 0.12;
/** A tapering spire as a box: this share of its width at the foot. */
const SPIRE_BODY = 0.7;

/** The wind's direction in the building's frame (unit, level). */
function localWind(b: BlockBuilding, w: Vec3): Vec3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const x = w.x * c - w.z * s;
  const z = w.x * s + w.z * c;
  const m = Math.hypot(x, z) || 1;
  return { x: x / m, y: 0, z: z / m };
}

/** A mobile home as one body as it rolls, and what each break-up makes of it: where the parts were on
 *  the standing unit (the debris field puts them where the body is). */
function unitPieces(b: BlockBuilding, rec: BlockFailure): BlockPiece[] {
  const out: BlockPiece[] = [];
  const X = { x: 1, y: 0, z: 0 };
  const total = unitMass(b);
  const floorMass = unitWeights(b).floor / GRAVITY;
  const body = (label: string, box: { dims: readonly [number, number, number]; y: number }, mass: number, kind: DebrisKind): BlockPiece => ({
    kind, def: { ...compact(label, box.dims[0], box.dims[1], box.dims[2], mass), ...(kind === "mobileHome" ? { bulky: true as const } : {}) },
    represents: 1, color: kind === "mobileHome" ? blockWallColor(b) : DEBRIS_COLORS.floorSection!, pos: { x: 0, y: box.y, z: 0 }, along: X, normal: UP, lifted: false, unit: true,
  });
  const chassis = BLOCK_TYPES[b.type].unit!.chassisShare * floorMass;
  const floor = unitFloorBox(b);
  if (rec.part === "roll") {
    const d = { x: 0, y: 0, z: localWind(b, rec.wind).z < 0 ? -1 : 1 };
    if (b.lost.shell) return [{ ...body("Mobile home floor", floor, total, "floorSection"), topple: { d, h: floor.dims[2] } }];
    const box = unitBox(b);
    return [{ ...body(DEBRIS_KINDS.mobileHome.label, box, total, "mobileHome"), topple: { d, h: box.dims[2] } }];
  }
  if (rec.part === "shell") {
    const still = { ...rec, wind: { x: 0, y: 0, z: 0 }, load: 0, capacity: 0, sign: -1 as const };
    b.cells.forEach((_, i) => {
      const st = b.cellState[i]!;
      if (st & CELL.roof) return;
      const takes = [...(st & CELL.deck ? [] : (["deck"] as const)), ...(st & (CELL.deck | CELL.cover) ? [] : (["cover"] as const))];
      out.push(...blockPieces(b, { ...still, part: "roof", index: i, takes }, HALF));
    });
    b.bays.forEach((_, i) => {
      const st = b.bayState[i]!;
      if (st & BAY.wall) return;
      if (!(st & BAY.glass)) out.push(...blockPieces(b, { ...still, part: "glass", index: i, takes: undefined }, HALF));
      out.push(...blockPieces(b, { ...still, part: "wall", index: i, takes: undefined }, HALF).map((p) => ({ ...p, topple: undefined })));
    });
    out.push(body("Mobile home floor", floor, floorMass, "floorSection"));
    return out;
  }
  if (rec.part === "chassis") {
    out.push({ ...body("Undercarriage", { dims: [floor.dims[0] * 0.9, floor.dims[1] * 0.6, 0.3], y: floor.y - 0.3 }, chassis, "floorSection"), unit: undefined, color: 0x3f3c3a });
    out.push(body("Mobile home floor", floor, floorMass - chassis, "floorSection"));
    return out;
  }
  // Wrecked: the floor in lengths.
  const n = WRECK_LENGTHS;
  const len = floor.dims[0] / n;
  for (let i = 0; i < n; i++)
    out.push({ kind: "floorSection", def: sheet("Floor section", len - GAP, floor.dims[1], floor.dims[2], (floorMass - chassis) / n), represents: 1, color: DEBRIS_COLORS.floorSection!, pos: { x: (i + 0.5 - n / 2) * len, y: floor.y, z: 0 }, along: X, normal: UP, lifted: false });
  return out;
}
/** Lengths a wrecked unit's floor comes apart in. */
const WRECK_LENGTHS = 4;
/** The middle of every spread: parts of a body start where they were on it. */
const HALF = () => 0.5;

/** A bin's or silo's: its roof in quarters; a bin gone over as one body, and the same one folded up; a silo's staves, most of them still
 *  held in slabs by their hoops, which go over together. */
function roundPieces(b: BlockBuilding, rec: BlockFailure, rng: () => number): BlockPiece[] {
  const out: BlockPiece[] = [];
  const mass = blockPartMass(b, rec.part, rec.index);
  const R = b.width / 2;
  const d = localWind(b, rec.wind);
  const around = (k: number, a = ((k % 4) * Math.PI) / 2) => ({ n: { x: Math.cos(a), y: 0, z: Math.sin(a) }, t: { x: -Math.sin(a), y: 0, z: Math.cos(a) } });
  if (rec.part === "roll" || rec.part === "wreck") {
    const { dims, mass: m, shape } = looseBody(b);
    const def = { ...compact(rec.part === "roll" ? DEBRIS_KINDS.grainBin.label : "Folded grain bin", ...dims, m), bulky: true as const, shape };
    const piece: BlockPiece = { kind: "grainBin", def, represents: 1, color: blockWallColor(b), pos: { x: 0, y: bodyMid(b) + CLEAR, z: 0 }, along: { x: 1, y: 0, z: 0 }, normal: UP, lifted: false, unit: true };
    return [rec.part === "roll" ? { ...piece, topple: { d, h: b.height } } : piece];
  }
  if (rec.part === "roof") {
    // Each quarter as a sheet as long as its slope, of its area.
    const long = Math.hypot(R, b.rise);
    const def = sheet(BLOCK_TYPES[b.type].round!.kind === "bin" ? "Bin roof section" : "Silo cap section", less(long), (Math.PI / 4) * R, THICK.sheets, mass / 4);
    for (let k = 0; k < 4; k++) {
      const { n } = around(k);
      const along = { x: (n.x * R) / long, y: -b.rise / long, z: (n.z * R) / long };
      const normal = { x: (n.x * b.rise) / long, y: R / long, z: (n.z * b.rise) / long };
      const out0 = R / 2 + 0.3;
      out.push({ kind: "metalSheet", def, represents: 1, color: blockRoofColor(b), pos: { x: n.x * out0, y: b.height + b.rise * 0.5 + 0.15, z: n.z * out0 }, along, normal, lifted: rec.sign > 0 });
    }
    return out;
  }
  if (rec.part !== "wall" && rec.part !== "foot") return out;
  const from = rec.part === "wall" ? 0 : fullFrom(b);
  const levels = (rec.part === "wall" ? fullFrom(b) : b.stories) - from;
  const foot = rec.part === "wall" ? fillY(b) : 0;
  const each = mass / (levels * 4);
  const t = BLOCK_TYPES[b.type].wallThickness;
  const stave = compact("Silo stave", b.storyHeight / 3, 0.25, t, 29);
  const slab = sheet("Silo wall section", SILO_SLAB * R, b.storyHeight - GAP, t, (1 - LOOSE_STAVES) * each);
  for (let i = 0; i < levels * 4; i++) {
    const { n, t: along } = around(i);
    const y = b.height - (from + Math.floor(i / 4) + 0.5) * b.storyHeight;
    const tall = levels * b.storyHeight;
    const topple = { d, h: tall, over: y - foot };
    out.push({ kind: "wallPanel", def: slab, represents: 1, color: shaded(blockWallColor(b), 0.86 + 0.2 * rng()), pos: { x: n.x * SILO_CHORD * R, y: y + CLEAR, z: n.z * SILO_CHORD * R }, along, normal: n, lifted: false, topple });
    for (let k = 0; k < STAVE_GROUPS; k++) {
      const u = ((k + 0.5 + 0.6 * (rng() - 0.5)) / STAVE_GROUPS - 0.5) * 1.5 * R;
      const up = (rng() - 0.5) * (b.storyHeight - 0.8);
      out.push({ kind: "block", def: stave, represents: (LOOSE_STAVES * each) / stave.mass / STAVE_GROUPS, color: shaded(blockWallColor(b), 0.82 + 0.3 * rng()), pos: { x: n.x * R + along.x * u + n.x * 0.2, y: y + up, z: n.z * R + along.z * u + n.z * 0.2 }, along: UP, normal: n, lifted: false, topple });
    }
  }
  return out;
}
/** The share of a silo's staves that come down loose (an estimate), and where a slab of the others lies: a chord, this long and this far from the
 *  middle (of the radius), so that no two of them meet. */
const LOOSE_STAVES = 1 / 2;
const SILO_SLAB = 0.9;
const SILO_CHORD = 0.89;
/** The bodies the loose ones of a quarter on one level are shown by. */
const STAVE_GROUPS = 4;
/** A color made this much lighter or darker: no two weathered staves are alike. */
const shaded = (hex: number, k: number): number => [16, 8, 0].reduce((c, s) => c | (Math.min(255, Math.round(((hex >> s) & 255) * k)) << s), 0);

/** The roof cell a failure is of. */
function cellOf(b: BlockBuilding, rec: BlockFailure): number {
  return rec.part === "panel" ? rec.index - b.bays.length : rec.index;
}

/** Brick veneer; a mall's is stucco and pale brick. */
export const veneerColor = (b: Pick<BlockBuilding, "type">): number => (BLOCK_TYPES[b.type].di === 11 ? 0xd8c7a6 : 0x9b5a44);
/** Steel frames' red primer. */
export const FRAME_COLOR = 0x8d2f25;

/** Height of a covered walkway's roof (m); a porch's is just under the eave. */
const CANOPY_Y = 3.2;
export const canopyY = (b: Pick<BlockBuilding, "height">): number => Math.min(CANOPY_Y, b.height - 0.2);
