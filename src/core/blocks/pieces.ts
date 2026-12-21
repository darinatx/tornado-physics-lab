/**
 * The debris a typed building's failed part becomes (Spec 22, Debris): its mass, as a few pieces
 * standing for the real ones, or as one body where it comes off whole (walls, doors, rooftop
 * units, walkway sections).
 */
import { GRAVITY } from "../../config/atmosphere";
import { BLOCK_MASS, BLOCK_TYPES } from "../../config/blockTypes";
import { compact, DEBRIS_COLORS, DEBRIS_KINDS, sheet } from "../../config/debris";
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

/** Real things that come off whole, as one rigid body each (Spec 04 v2.0). */
export function blockPieces(b: BlockBuilding, rec: BlockFailure, rng: () => number): BlockPiece[] {
  const mass = blockPartMass(b, rec.part, rec.index);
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
    const hx = b.width / b.nx / 2;
    const hz = b.depth / b.nz / 2;
    const lifted = rec.sign > 0;
    const along = b.width / b.nx >= b.depth / b.nz ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
    const over = (y: number) => () => ({ x: c.x + spread(hx), y: b.height + y, z: c.z + spread(hz) });
    if (rec.part === "cover") share("insulationBoard", 2, mass, over(0.25), along, UP, lifted);
    else if (rec.part === "deck" || rec.part === "panel") share("metalSheet", 2, mass, over(0.15), along, UP, lifted, rec.part === "panel" ? wallColor : undefined);
    else if (rec.part === "hvac") {
      const k = DEBRIS_KINDS.rooftopUnit;
      const def = compact(k.label, k.dims[0], k.dims[1], k.dims[2], mass);
      out.push({ kind: "rooftopUnit", def, represents: 1, color: DEBRIS_COLORS.rooftopUnit!, pos: { x: c.x, y: b.height + k.dims[2] / 2 + 0.1, z: c.z }, along: { x: 1, y: 0, z: 0 }, normal: UP, lifted: false });
    } else share("joist", 1, mass, over(0.1), along, UP, lifted);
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
    const f = b.frames[rec.index]!;
    share("joist", 2, mass, () => ({ x: f.x, y: b.height * (0.5 + 0.5 * rng()), z: spread(b.depth / 2) }), { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }, false, 0x8d2f25);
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
    case "parapet":
      if (t.parapetWeight < t.wallWeight) share("chunk", 2, mass, () => at(spread(w.len / 2), b.height + t.parapet / 2, rec.sign * -0.3), along, n, false, wallColor);
      else share("block", 2, mass, () => at(spread(w.len / 2), b.height + t.parapet / 2, rec.sign * -0.3), along, n, false);
      break;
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
    case "panel":
      share("metalSheet", 2, mass, () => at(spread(w.len / 2 - 1), b.height * (0.3 + 0.5 * rng()), rec.sign * -0.3), along, n, false, wallColor);
      break;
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

/** Height of a covered walkway's roof (m). */
export const CANOPY_Y = 3.2;
