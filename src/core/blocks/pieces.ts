/**
 * The debris a typed building's failed part becomes (Spec 22, Debris): its mass, in pieces of the
 * size it had (roof sections, lapped sheets, wall slabs, frame members), or for loose small stuff as a
 * few pieces standing for the real ones.
 */
import { GRAVITY } from "../../config/atmosphere";
import { BLOCK_MASS, BLOCK_TYPES } from "../../config/blockTypes";
import { compact, DEBRIS_COLORS, DEBRIS_KINDS, rod, sheet } from "../../config/debris";
import type { DebrisKind, DebrisKindDef } from "../../config/debris";
import { faceTangent, LOCAL_NORMALS } from "../damage/layout";
import type { Vec3 } from "../math/vec";
import { bayCenter } from "./layout";
import { bayOpening } from "./contact";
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
  /** Tips over about its base toward `d` (its height `h`). */
  topple?: { d: Vec3; h: number };
}

/** Wall colors as drawn. */
export const BLOCK_WALL_COLOR: Record<BlockBuilding["type"], number> = { stripMall: 0xcdb99a, bigBox: 0xc9c3b6, warehouse: 0xd3d2cd, metalBuilding: 0x9fb0bb };

/** Light single-ply membrane, or a metal building's roof panels. */
export const BLOCK_ROOF_COLOR: Record<BlockBuilding["type"], number> = { stripMall: 0xd8d6cf, bigBox: 0xe2e0da, warehouse: 0xdad8d2, metalBuilding: 0xb4bec4 };

/** Joists (purlins) drawn across an open roof cell, and released when they go. */
export const OPEN_JOISTS = 3;

/** Sections a roof cell or a metal wall bay breaks into (Spec 22, decision 9). */
const SECTIONS = 2;
/** Lengths a frame's rafter breaks into: its bolted splices. */
const RAFTERS = 4;
/** Kept between a section and its neighbors' (m), so none is made touching what still stands. */
const GAP = 0.1;
/** Thicknesses (m): roof structure with its deck, lapped sheets, and the covering on them. */
const THICK = { roof: 0.3, sheets: 0.05, cover: 0.06 } as const;

const UP: Vec3 = { x: 0, y: 1, z: 0 };

/** Mass of a part (kg). The parts of a building add up to its dead loads; anchorage and bracing
 *  release nothing. */
export function blockPartMass(b: BlockBuilding, part: BlockFailure["part"], index: number): number {
  const t = BLOCK_TYPES[b.type];
  const cell = (b.width / b.nx) * (b.depth / b.nz);
  const roof = (t.roofDead - t.deckDead) / GRAVITY;
  const w = b.bays[index];
  const solid = () => (t.wallWeight / GRAVITY) * (w!.area - w!.glassArea - w!.doorArea);
  switch (part) {
    case "trim": return BLOCK_MASS.trim * w!.len;
    case "cover": return (t.deckDead / GRAVITY - BLOCK_MASS.deck) * cell;
    case "deck": return BLOCK_MASS.deck * cell;
    case "glass": return BLOCK_MASS.glass * w!.glassArea;
    case "door": return BLOCK_MASS.door * w!.doorArea;
    case "parapet": return (t.parapetWeight / GRAVITY) * t.parapet * w!.len;
    case "canopy": return BLOCK_MASS.canopy * t.canopy * w!.len;
    case "hvac": return b.cells[index]!.hvacMass;
    case "roof": return roof * cell;
    case "wall":
    case "endWall": return solid();
    case "crossWall": return (t.wallWeight / GRAVITY) * b.depth * b.height;
    case "panel": return index < b.bays.length ? solid() : (t.deckDead / GRAVITY) * cell;
    case "purlin": return BLOCK_MASS.purlin * cell;
    // Half of each bay beside it.
    case "frame": return ((roof - BLOCK_MASS.purlin) * cell * b.nz * b.frames[index]!.cols.length) / 2;
    case "anchorage":
    case "bracing": return 0;
  }
}

/** Roof parts that leave in the piece of what held them, when they go with it. */
const inOnePiece = (b: BlockBuilding, rec: BlockFailure): boolean =>
  (rec.with === "roof" || rec.with === "purlin" || rec.with === "deck") && (rec.part === "cover" || rec.part === "deck" || (rec.part === "panel" && rec.index >= b.bays.length));

/** The pieces a failure releases, in the building's frame. */
export function blockPieces(b: BlockBuilding, rec: BlockFailure, rng: () => number): BlockPiece[] {
  if (inOnePiece(b, rec)) return [];
  const own = blockPartMass(b, rec.part, rec.index);
  const mass = own + (rec.takes ?? []).reduce((m, part) => m + blockPartMass(b, part, part === "panel" ? b.bays.length + rec.index : cellOf(b, rec)), 0);
  if (mass <= 0) return [];
  const t = BLOCK_TYPES[b.type];
  const out: BlockPiece[] = [];
  const wallColor = BLOCK_WALL_COLOR[b.type];
  const share = (kind: DebrisKind, n: number, m: number, at: () => Vec3, along: Vec3 | null, normal: Vec3 | null, lifted: boolean, color = DEBRIS_COLORS[kind] ?? 0x999999) => {
    const def = DEBRIS_KINDS[kind];
    for (let i = 0; i < n; i++) out.push({ kind, def, represents: m / (n * def.mass), color, pos: at(), along, normal, lifted });
  };
  const spread = (half: number) => (rng() * 2 - 1) * half * 0.8;

  // Parts of a roof cell: just above where they were.
  const c = rec.part === "panel" ? b.cells[rec.index - b.bays.length] : rec.part === "cover" || rec.part === "deck" || rec.part === "roof" || rec.part === "purlin" || rec.part === "hvac" ? b.cells[rec.index] : undefined;
  if (c) {
    const lx = b.width / b.nx;
    const lz = b.depth / b.nz;
    const hx = lx / 2;
    const hz = lz / 2;
    const lifted = rec.sign > 0;
    const covered = rec.takes?.includes("cover") ?? false;
    const decked = rec.takes?.some((p) => p === "deck" || p === "panel") ?? false;
    const roof = covered || b.type === "metalBuilding" ? BLOCK_ROOF_COLOR[b.type] : DEBRIS_COLORS.metalSheet!;
    /** The cell in sections side by side along its longer side, each lying where it was. */
    const sections = (kind: DebrisKind, label: string, thick: number, base: number) => {
      const wide = lx >= lz;
      const step = (wide ? lx : lz) / SECTIONS;
      const def = sheet(label, (wide ? lz : lx) - GAP, step - GAP, thick, mass / SECTIONS);
      for (let i = 0; i < SECTIONS; i++) {
        const u = (i + 0.5 - SECTIONS / 2) * step;
        out.push({ kind, def, represents: 1, color: roof, pos: { x: c.x + (wide ? u : 0), y: base + thick / 2, z: c.z + (wide ? 0 : u) }, along: wide ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }, normal: UP, lifted });
      }
    };
    const along = b.width / b.nx >= b.depth / b.nz ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
    const over = (y: number) => () => ({ x: c.x + spread(hx), y: b.height + y, z: c.z + spread(hz) });
    if (rec.part === "cover") share("insulationBoard", 4, mass, over(0.25), along, UP, lifted);
    else if (rec.part === "deck" || rec.part === "panel") sections("metalSheet", rec.part === "deck" ? "Roof deck section" : "Metal roof panels", THICK.sheets + (covered ? THICK.cover : 0), b.height + 0.05);
    else if (rec.part === "hvac") {
      const k = DEBRIS_KINDS.rooftopUnit;
      const def = compact(k.label, k.dims[0], k.dims[1], k.dims[2], mass);
      out.push({ kind: "rooftopUnit", def, represents: 1, color: DEBRIS_COLORS.rooftopUnit!, pos: { x: c.x, y: b.height + k.dims[2] / 2 + 0.1, z: c.z }, along: { x: 1, y: 0, z: 0 }, normal: UP, lifted: false });
    } else if (decked) sections("roofPanel", "Roof section", THICK.roof, b.height - THICK.roof);
    else {
      // Bare joists front to back; a metal building's purlins along it, over the frames.
      const metal = b.frames.length > 0;
      const len = metal ? lx : lz;
      const def = rod(metal ? "Steel purlin" : "Steel joist", len, 0.2, 0.1, (DEBRIS_KINDS.joist.mass / DEBRIS_KINDS.joist.dims[0]) * len);
      for (let k = 0; k < OPEN_JOISTS; k++) {
        const f = (k + 0.5) / OPEN_JOISTS - 0.5;
        out.push({ kind: "joist", def, represents: mass / (OPEN_JOISTS * def.mass), color: DEBRIS_COLORS.joist!, pos: { x: c.x + (metal ? 0 : f * lx), y: b.height - 0.1, z: c.z + (metal ? f * lz : 0) }, along: metal ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 }, normal: UP, lifted });
      }
    }
    return out;
  }

  if (rec.part === "crossWall") {
    const w = b.crossWalls[rec.index]!;
    // It falls with the wind along the building, in lengths of about its height.
    const n = Math.max(1, Math.round(b.depth / b.height));
    const cos = Math.cos(b.yaw);
    const sin = Math.sin(b.yaw);
    const d = rec.wind.x * cos - rec.wind.z * sin < 0 ? -1 : 1;
    const len = b.depth / n;
    const def = sheet("Block wall section", len, b.height, t.wallThickness, mass / n);
    for (let i = 0; i < n; i++)
      out.push({ kind: "wallPanel", def, represents: 1, color: DEBRIS_COLORS.block!, pos: { x: w.x, y: b.height / 2 + 0.02, z: (i + 0.5) * len - b.depth / 2 }, along: { x: 0, y: 0, z: 1 }, normal: { x: d, y: 0, z: 0 }, lifted: false, topple: { d: { x: d, y: 0, z: 0 }, h: b.height } });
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
  const o = bayOpening(b, rec.index);
  switch (rec.part) {
    case "trim":
      share("flashing", 1, mass, () => at(spread(w.len / 2), b.height + t.parapet, 0.15), along, n, true);
      break;
    case "glass":
      share("glass", 2, mass, () => at(spread(o!.half), o!.y0 + rng() * (o!.y1 - o!.y0), 0.1), along, n, false);
      break;
    case "parapet": {
      const def = sheet("Parapet section", w.len - GAP, t.parapet, t.wallThickness, mass);
      const d = rec.sign > 0 ? -1 : 1;
      out.push({ kind: "wallPanel", def, represents: 1, color: wallColor, pos: at(0, b.height + t.parapet / 2 + 0.02, 0), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h: t.parapet } });
      break;
    }
    case "canopy": {
      const def = sheet(DEBRIS_KINDS.canopy.label, w.len, t.canopy, 0.2, mass);
      out.push({ kind: "canopy", def, represents: 1, color: DEBRIS_COLORS.canopy!, pos: at(0, CANOPY_Y, t.canopy / 2 + 0.05), along, normal: UP, lifted: rec.sign > 0 });
      break;
    }
    case "door": {
      const def = sheet("Overhead door", t.door.width, t.door.height, 0.05, mass);
      const d = rec.sign > 0 ? -1 : 1;
      out.push({ kind: "garageDoor", def, represents: 1, color: DEBRIS_COLORS.garagePanel!, pos: at(0, t.door.height / 2 + 0.02, d * 0.1), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h: t.door.height } });
      break;
    }
    case "panel": {
      const step = w.len / SECTIONS;
      const def = sheet("Metal wall panels", step - GAP, b.height, THICK.sheets, mass / SECTIONS);
      const d = rec.sign > 0 ? -1 : 1;
      for (let i = 0; i < SECTIONS; i++)
        out.push({ kind: "metalSheet", def, represents: 1, color: wallColor, pos: at((i + 0.5 - SECTIONS / 2) * step, b.height / 2 + 0.02, 0), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h: b.height } });
      break;
    }
    default: {
      // A length of block wall or a tilt-up panel falls as one slab about its base, inward when
      // it was pushed in.
      const def = sheet(b.type === "warehouse" ? "Concrete wall panel" : "Block wall section", w.len, b.height, t.wallThickness, mass);
      const d = rec.sign > 0 ? -1 : 1;
      out.push({ kind: "wallPanel", def, represents: 1, color: wallColor, pos: at(0, b.height / 2 + 0.02, 0), along, normal: n, lifted: false, topple: { d: { x: d * n.x, y: 0, z: d * n.z }, h: b.height } });
    }
  }
  return out;
}

/** The roof cell a failure is of. */
function cellOf(b: BlockBuilding, rec: BlockFailure): number {
  return rec.part === "panel" ? rec.index - b.bays.length : rec.index;
}

/** Steel frames' red primer. */
export const FRAME_COLOR = 0x8d2f25;

/** Height of a covered walkway's roof (m). */
export const CANOPY_Y = 3.2;
