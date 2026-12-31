/**
 * Layout of a typed building's block (Spec 22): wall bays, roof cells, rooms, cross walls and
 * frames. Local frame as Spec 03: X along the front, Z front to back, faces 0:+X, 1:+Z, 2:−X,
 * 3:−Z (the front). Bays line up with the roof cells behind them.
 */
import { BLOCK_SAMPLE_HEIGHT, BLOCK_SAMPLE_SPACING, BLOCK_TYPES, BUILDING_KINDS, ENTRY } from "../../config/blockTypes";
import type { BlockType, BlockTypeId, BuildingKind, Gate } from "../../config/blockTypes";
import type { ConstructionClass } from "../../config/buildings";
import { faceTangent, LOCAL_NORMALS } from "../damage/layout";
import type { Vec3 } from "../math/vec";
import { drawRound, riseOf, storyOf } from "./round";
import { BAY, CELL } from "./types";
import type { BlockBuilding, BlockSpec, CrossWall, Frame, RoofCell, WallBay } from "./types";

/** A random building of a type at (x, z): plan within the type's range, own random stream. */
export function randomBlockSpec(type: BlockTypeId, id: number, rng: () => number, x = 0, z = 0, yaw = 0, cls: ConstructionClass = "standard"): BlockSpec {
  const t = BLOCK_TYPES[type];
  const between = (r: readonly [number, number]) => r[0] + rng() * (r[1] - r[0]);
  const spec: BlockSpec = { id, type, x, z, yaw, width: between(t.width), depth: between(t.depth), cls, seed: Math.floor(rng() * 0x100000000) };
  if (t.stories) spec.stories = t.stories[0] + Math.floor(rng() * (t.stories[1] - t.stories[0] + 1));
  if (t.round) drawRound(spec, rng);
  return spec;
}

/** Kept between two blocks of one building (m): they touch, and never overlap. */
const JOINT = 0.05;
/** How far outside a wall what comes off it starts (m): gutters, glass and brick all lie within this. */
const INNER_REACH = 0.25;
/** A school's rear wing, behind the front one: shorter, to stay on its plot. */
const REAR_WING = 0.72;
/** A mall's side wings, of the main hall's length. */
const MALL_WING = 0.37;

/** The plan cells a penthouse stands over (Spec 22 v1.11): the middle ones, one or two each way; from
 *  the first to before the last. */
export function penthouseCells(nx: number, nz: number): { x0: number; x1: number; z0: number; z1: number } {
  const mid = (n: number) => {
    const k = n >= 4 ? 2 : 1;
    const from = Math.floor((n - k) / 2);
    return [from, from + k] as const;
  };
  const [x0, x1] = mid(nx);
  const [z0, z1] = mid(nz);
  return { x0, x1, z0, z1 };
}

/** Put a penthouse on a block's roof. */
function crown(p: BlockSpec, on: BlockSpec): void {
  const { nx, nz } = bayCounts(on);
  const c = penthouseCells(nx, nz);
  const w = on.width / nx;
  const d = on.depth / nz;
  on.penthouse = true;
  const at = blockToWorld(on, ((c.x0 + c.x1 - nx) / 2) * w, 0, ((c.z0 + c.z1 - nz) / 2) * d);
  Object.assign(p, { width: (c.x1 - c.x0) * w, depth: (c.z1 - c.z0) * d, elevation: (on.stories ?? 1) * BLOCK_TYPES[on.type].height, x: at.x, z: at.z, yaw: on.yaw });
}

/** A random building of a kind (Spec 22 v1.7): its blocks, with ids from `id` on, the first at (x, z).
 *  `plan`: what a town plan fixes of its first block. */
/** The same blocks, each knowing which others stand right against it (within half a meter), of its own building or an attached one. */
export function withBeside(blocks: readonly BlockSpec[]): BlockSpec[] {
  return blocks.map((b) => {
    const near = blocks.flatMap((o) => {
      if (o === b || Math.abs(o.x - b.x) > 200 || Math.abs(o.z - b.z) > 200) return [];
      const [at, t, turn] = [worldToBlock(b, o.x, 0, o.z), BLOCK_TYPES[o.type], o.yaw - b.yaw];
      const [c, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
      if (Math.abs(at.x) > (b.width + o.width * c + o.depth * s) / 2 + 0.5 || Math.abs(at.z) > (b.depth + o.width * s + o.depth * c) / 2 + 0.5) return [];
      const height = (o.elevation ?? t.unit?.floor ?? 0) + (o.stories ?? 1) * storyOf(o);
      return [{ x: at.x, z: at.z, turn, width: o.width, depth: o.depth, height, rise: riseOf(o) }];
    });
    return near.length ? { ...b, beside: near } : b;
  });
}

export function buildingSpecs(kind: BuildingKind, id: number, rng: () => number, x = 0, z = 0, yaw = 0, cls: ConstructionClass = "standard", plan?: { stories?: number; maxDepth?: number; maxWidth?: number; width?: number; depth?: number }): BlockSpec[] {
  const list = BUILDING_KINDS[kind].map((t, k) => randomBlockSpec(t, id + k, rng, x, z, yaw, cls));
  if (plan?.stories) list[0]!.stories = plan.stories;
  if (plan?.maxDepth) list[0]!.depth = Math.min(list[0]!.depth, plan.maxDepth);
  if (plan?.maxWidth) list[0]!.width = Math.min(list[0]!.width, plan.maxWidth);
  if (plan?.width) list[0]!.width = plan.width;
  if (plan?.depth) list[0]!.depth = plan.depth;
  const [a, b, g] = list as [BlockSpec, BlockSpec?, BlockSpec?];
  const put = (s: BlockSpec, lx: number, lz: number, turn = 0) => {
    const p = blockToWorld({ x, z, yaw }, lx, 0, lz);
    Object.assign(s, { x: p.x, z: p.z, yaw: yaw + turn });
  };
  if (kind === "church") put(b!, a.width / 2 + b!.width / 2 + JOINT, 0);
  if (kind === "school") {
    // An L open to the rear: the rear wing behind the front one's west end, the gym in the corner.
    b!.width *= REAR_WING;
    put(b!, -a.width / 2 + b!.depth / 2, a.depth / 2 + b!.width / 2 + JOINT, Math.PI / 2);
    put(g!, -a.width / 2 + b!.depth + g!.width / 2 + JOINT, a.depth / 2 + g!.depth / 2 + JOINT);
  }
  if (kind === "hospital") {
    // The main block behind, its two wings side by side in front of it.
    const w = list[2]!;
    const front = -a.depth / 2 - JOINT;
    put(b!, -b!.width / 2 - JOINT / 2, front - b!.depth / 2);
    put(w, w.width / 2 + JOINT / 2, front - w.depth / 2);
  }
  if (kind === "highSchool") {
    // Two classroom wings in an L, the gym in its corner and the auditorium at the front wing's other end.
    const hall = list[3]!;
    b!.width *= REAR_WING;
    put(b!, -a.width / 2 + b!.depth / 2, a.depth / 2 + b!.width / 2 + JOINT, Math.PI / 2);
    put(g!, -a.width / 2 + b!.depth + g!.width / 2 + JOINT, a.depth / 2 + g!.depth / 2 + JOINT);
    put(hall, a.width / 2 + hall.width / 2 + JOINT, (hall.depth - a.depth) / 2);
  }
  if (kind === "mall") {
    // A cross: the hall, a wing out of the middle of each side of it, and a department store at each of the four ends.
    put(b!, -(a.width + b!.width) / 2 - JOINT, 0);
    put(g!, (a.width + g!.width) / 2 + JOINT, 0);
    for (const [k, side] of [[3, -1], [5, 1]] as const) {
      const [wing, store] = [list[k]!, list[k + 1]!];
      wing.width *= MALL_WING;
      const out = a.depth / 2 + JOINT + wing.width;
      put(wing, 0, side * (out - wing.width / 2), Math.PI / 2);
      put(store, 0, side * (out + JOINT + store.width / 2), Math.PI / 2);
    }
  }
  if (BLOCK_TYPES[list[list.length - 1]!.type].onRoof) crown(list[list.length - 1]!, a);
  if (list.length > 1) for (const s of list) s.group = id;
  return list;
}

/** The plan rectangle around some blocks (world axes, m; turned by quarter turns only). */
export function footprint(list: readonly Pick<BlockSpec, "x" | "z" | "yaw" | "width" | "depth">[]): { x0: number; z0: number; x1: number; z1: number } {
  const out = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
  for (const b of list) {
    const c = Math.abs(Math.cos(b.yaw));
    const s = Math.abs(Math.sin(b.yaw));
    const hx = (b.width * c + b.depth * s) / 2;
    const hz = (b.width * s + b.depth * c) / 2;
    out.x0 = Math.min(out.x0, b.x - hx);
    out.x1 = Math.max(out.x1, b.x + hx);
    out.z0 = Math.min(out.z0, b.z - hz);
    out.z1 = Math.max(out.z1, b.z + hz);
  }
  return out;
}

/** Is this block the one its building is counted by? */
export const isLead = (b: Pick<BlockSpec, "id" | "group">): boolean => b.group === undefined || b.group === b.id;

/** Bays along each plan axis. */
export function bayCounts(spec: Pick<BlockSpec, "type" | "width" | "depth">): { nx: number; nz: number } {
  const { bay, pitch, round } = BLOCK_TYPES[spec.type];
  // A bin's or silo's: a quarter of its wall on each face.
  if (round) return { nx: 1, nz: 1 };
  // A gable has one cell on each slope.
  return { nx: Math.max(2, Math.round(spec.width / bay)), nz: pitch ? 2 : Math.max(2, Math.round(spec.depth / bay)) };
}

/** Where a block stands: a mobile home may have slid off its piers. */
export type BlockPlace = Pick<BlockSpec, "x" | "z" | "yaw"> & { shift?: { x: number; z: number } | null };

export function blockToWorld(b: BlockPlace, lx: number, ly: number, lz: number): Vec3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: b.x + (b.shift?.x ?? 0) + lx * c + lz * s, y: ly, z: b.z + (b.shift?.z ?? 0) - lx * s + lz * c };
}

export function worldToBlock(b: BlockPlace, x: number, y: number, z: number): Vec3 {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const dx = x - b.x - (b.shift?.x ?? 0);
  const dz = z - b.z - (b.shift?.z ?? 0);
  return { x: dx * c - dz * s, y, z: dx * s + dz * c };
}

/** Local center of a wall bay at height y. */
export function bayCenter(b: Pick<BlockSpec, "width" | "depth">, w: Pick<WallBay, "face" | "u">, y: number): Vec3 {
  const n = LOCAL_NORMALS[w.face]!;
  const t = faceTangent(w.face);
  const half = w.face % 2 === 0 ? b.width / 2 : b.depth / 2;
  return { x: n.x * half + t.x * w.u, y, z: n.z * half + t.z * w.u };
}

export interface BlockLayout {
  nx: number;
  nz: number;
  bays: WallBay[];
  cells: RoofCell[];
  crossWalls: CrossWall[];
  frames: Frame[];
  rooms: number;
  stories: number;
  /** The ground floor above the ground (m). */
  floorY: number;
  /** Local sample points; those at the roof first. */
  samples: { x: number; y: number; z: number }[];
}

/** Is bay k of n on this face an overhead-door bay? `docks`: how many stand together, and at which end of the wall. */
function hasDoor(t: BlockType, face: number, k: number, n: number, docks?: number): boolean {
  const d = t.doors;
  if (!d || d.face !== face) return false;
  if (docks) {
    // (Along the rear wall bays are counted from +X, along the front from −X.)
    const from = (docks > 0) === (face === 1) ? k : n - 1 - k;
    return from >= 1 && from <= Math.abs(docks);
  }
  if (d.every) return k % d.every === 1 % d.every;
  // `count` doors spread evenly along the face
  for (let i = 0; i < d.count!; i++) if (k === Math.floor(((i + 0.5) * n) / d.count!)) return true;
  return false;
}

/** Has bay k of n on this face glass, if it has no overhead door? `top`: is it in the top story? */
const hasGlass = (t: BlockType, face: number, k: number, top: boolean): boolean =>
  (t.glassFaces ?? [3]).includes(face) && (!t.glassTop || top) && t.glassEvery > 0 && k % t.glassEvery === (t.glassEvery > 1 ? 1 : 0);

/**
 * Where along a face an entry door this wide goes, as near as can be to `u`: in the wall between the windows, or in the middle of a storefront's glass
 * where that leaves no room (`glass`; Spec 22 v1.24). `u`: as a bay's (m).
 */
export function entryPlace(spec: BlockSpec, face: number, u: number, width: number): { u: number; glass: boolean } {
  const t = BLOCK_TYPES[spec.type];
  const { nx, nz } = bayCounts(spec);
  const [n, long] = face % 2 === 0 ? [nz, spec.depth] : [nx, spec.width];
  const len = long / n;
  const half = width / 2 + ENTRY.beside;
  let best = 0;
  let off = Infinity;
  const offer = (v: number) => Math.abs(v - u) < off && ((best = v), (off = Math.abs(v - u)));
  const gate = t.gate && (spec.gate ?? t.gate);
  if (gate?.face === face) {
    // Beside a wide door, on the side it was asked for.
    const side = u < 0 ? -1 : 1;
    const [near, far] = [gate.width / 2 + half, long / 2 - half];
    return { u: side * Math.min(far, Math.max(near, Math.abs(u))), glass: false };
  }
  let from = -long / 2;
  const glass: number[] = [];
  for (let k = 0; k <= n; k++) {
    // The wall up to this bay's opening, or to the corner.
    const at = (k + 0.5 - n / 2) * len;
    const door = k < n && hasDoor(t, face, k, n, spec.docks);
    const open = k === n ? 0 : door ? t.door.width : hasGlass(t, face, k, (spec.stories ?? 1) === 1) ? glassWidth(t, face, true, len, spec.plain) : 0;
    if (k < n && !open) continue;
    const to = k === n ? long / 2 : at - open / 2;
    if (to - from >= 2 * half) offer(Math.max(from + half, Math.min(to - half, u)));
    if (k < n && !door) glass.push(at);
    from = at + open / 2;
  }
  const none = off === Infinity;
  if (none) glass.forEach(offer);
  return { u: best, glass: none };
}

/** The glass a bay has: a storefront's on the ground story's front, where the type has one. */
/** The wall a building shows the street: its front, or for one with ordinary windows all round the wall its first door is in (apartments stand with their long side to the street). */
export const streetFace = (b: Pick<BlockSpec, "plain" | "entries">): number => (b.plain && b.entries?.length ? b.entries[0]!.face : 3);
export const glassOf = (t: BlockType, face: number, ground: boolean, plain?: true): { width: number; height: number; sill?: number } => (t.shopFront && ground && face === 3 && !plain ? t.shopFront : t.glass);
/** Its width in a bay this long (m): a curtain wall's runs nearly from column to column. */
const glassWidth = (t: BlockType, face: number, ground: boolean, len: number, plain?: true): number => Math.min(glassOf(t, face, ground, plain).width, len * (t.family === "framed" ? 0.95 : 0.8));

/** Is a place in this block's frame inside one that stands beside it? */
const inBeside = (spec: BlockSpec, x: number, y: number, z: number): boolean =>
  (spec.beside ?? []).some((o) => {
    const l = worldToBlock({ x: o.x, z: o.z, yaw: o.turn }, x, y, z);
    return Math.abs(l.x) < o.width / 2 && Math.abs(l.z) < o.depth / 2 && y < o.height + o.rise * (1 - (2 * Math.abs(l.z)) / o.depth);
  });

/** What a bay has none of (BAY bits): what would be just outside its wall, inside a neighbor. */
function innerOf(spec: BlockSpec, face: number, u: number, len: number, foot: number, eave: number, parapet: number): number {
  const n = LOCAL_NORMALS[face]!;
  // (Also where a neighbor stands behind only some of it: what comes off starts anywhere along it.)
  const behind = (y: number) =>
    [-0.45, -0.2, 0, 0.2, 0.45].some((k) => {
      const c = bayCenter(spec, { face, u: u + k * len }, 0);
      return inBeside(spec, c.x + INNER_REACH * n.x, y, c.z + INNER_REACH * n.z);
    });
  return ([0.1, 0.5, 0.9].some((k) => behind(foot + k * (eave - foot))) ? BAY.glass | BAY.veneer | BAY.wall : 0) | (behind(eave + parapet - 0.05) ? BAY.trim | BAY.parapet : 0);
}

/** What of a large door (Spec 25) lies in each bay of its face: from and to along the wall from the bay's middle (m); none where another
 *  block stands against it. */
function gateBays(spec: BlockSpec, gate: Gate, n: number, len: number, foot: number): Map<number, readonly [number, number]> {
  const out = new Map<number, readonly [number, number]>();
  for (let k = 0; k < n; k++) {
    const u = (k + 0.5 - n / 2) * len;
    const from = Math.max(-len / 2, -gate.width / 2 - u);
    const to = Math.min(len / 2, gate.width / 2 - u);
    if (to - from < 0.01) continue;
    if (spec.beside && innerOf(spec, gate.face, u, len, foot, foot + BLOCK_TYPES[spec.type].height, 0)) return new Map();
    out.set(k, [from, to]);
  }
  return out;
}

export function layoutBlock(spec: BlockSpec, rng: () => number): BlockLayout {
  const t = BLOCK_TYPES[spec.type];
  const { nx, nz } = bayCounts(spec);
  const dx = spec.width / nx;
  const dz = spec.depth / nz;
  const stories = spec.stories ?? 1;
  const floorY = spec.elevation ?? t.unit?.floor ?? 0;
  const framed = t.family === "framed";

  // Rooms: shops of 1–2 bays, or the whole block.
  const roomOfCol: number[] = [];
  const crossAt: number[] = []; // a cross wall stands on the left of these columns
  let rooms = 1;
  if (t.shopBays) {
    rooms = 0;
    for (let col = 0; col < nx; ) {
      const n = Math.min(nx - col, t.shopBays[0] + Math.floor(rng() * (t.shopBays[1] - t.shopBays[0] + 1)));
      if (col > 0) crossAt.push(col);
      for (let i = 0; i < n; i++) roomOfCol.push(framed ? 0 : rooms);
      rooms++;
      col += n;
    }
    // A framed building's light inside walls don't seal: each story is one compartment.
    if (framed) rooms = 1;
  } else for (let col = 0; col < nx; col++) roomOfCol.push(0);

  // Wind samples: a grid no coarser than BLOCK_SAMPLE_SPACING; each part takes the nearest.
  // (A bin's or silo's: one at its middle.)
  const mx = t.round ? 1 : Math.ceil(spec.width / BLOCK_SAMPLE_SPACING);
  const mz = t.round ? 1 : Math.ceil(spec.depth / BLOCK_SAMPLE_SPACING);
  const samples: { x: number; y: number; z: number }[] = [];
  const layer = (y: number) => {
    for (let j = 0; j < mz; j++) for (let i = 0; i < mx; i++) samples.push({ x: ((i + 0.5) / mx - 0.5) * spec.width, y, z: ((j + 0.5) / mz - 0.5) * spec.depth });
  };
  const top = floorY + stories * storyOf(spec);
  layer(top);
  // A framed building's walls take the wind at their own height: a layer amid every few stories.
  const per = Math.max(1, Math.floor(BLOCK_SAMPLE_HEIGHT / t.height));
  const layered = framed && stories > 1;
  if (layered) for (let k = 0; k < stories; k += per) layer(top - ((k + Math.min(stories, k + per)) / 2) * t.height);
  /** Where a story's samples start. */
  const layerOf = (story: number) => (layered ? (1 + Math.floor(story / per)) * mx * mz : 0);
  const cellIndex = (v: number, size: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor((v / size + 0.5) * n)));
  const nearest = (x: number, z: number) => cellIndex(z, spec.depth, mz) * mx + cellIndex(x, spec.width, mx);

  // The roof under a penthouse.
  const covered = new Set<number>();
  if (spec.penthouse) {
    const p = penthouseCells(nx, nz);
    for (let iz = p.z0; iz < p.z1; iz++) for (let ix = p.x0; ix < p.x1; ix++) covered.add(iz * nx + ix);
  }

  // Rooftop units: one per shop, or spread over the roof by area.
  const units = new Set<number>();
  if (t.hvacPer === "shop") {
    for (let r = 0; r < rooms; r++) {
      const cols = roomOfCol.flatMap((q, col) => (q === r ? [col] : []));
      units.add(Math.floor(rng() * nz) * nx + cols[Math.floor(rng() * cols.length)]!);
    }
  } else if (t.hvacPer > 0) {
    const n = Math.min(nx * nz - covered.size, Math.max(1, Math.round((spec.width * spec.depth) / t.hvacPer)));
    while (units.size < n) {
      const c = Math.floor(rng() * nx * nz);
      if (!covered.has(c)) units.add(c);
    }
  }

  const bays: WallBay[] = [];
  const gate = t.gate && (spec.gate ?? t.gate);
  const h = storyOf(spec);
  const ring = 2 * (nx + nz);
  const lid = nx * nz;
  const firstOf = [0, nz, nz + nx, 2 * nz + nx];
  const countOf = [nz, nx, nz, nx];
  for (let story = 0; story < stories; story++) for (let face = 0; face < 4; face++) {
    const n = countOf[face]!;
    const ground = story === stories - 1;
    const len = t.round ? (Math.PI / 4) * dx : face % 2 === 0 ? dz : dx;
    const wide = gate && ground && gate.face === face ? gateBays(spec, gate, n, len, floorY) : null;
    const wideBays = wide && [...wide.keys()].map((k) => bays.length + k);
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5 - n / 2) * len;
      // Tangents run +z on face 0, −x on 1, −z on 2, +x on 3.
      const ix = face === 0 ? nx - 1 : face === 2 ? 0 : face === 3 ? k : nx - 1 - k;
      const iz = face === 1 ? nz - 1 : face === 3 ? 0 : face === 0 ? k : nz - 1 - k;
      const part = wide?.get(k);
      const door = !!part || (ground && hasDoor(t, face, k, n, spec.docks));
      const foot = floorY + (stories - 1 - story) * h;
      const inner = spec.beside ? innerOf(spec, face, u, len, foot, foot + h, t.parapet) : 0;
      const glass = !door && !(inner & BAY.glass) && hasGlass(t, face, k, story === 0);
      const braces: number[] = [];
      if (len / 2 <= h && !t.round) {
        if (k === 0) braces.push(story * ring + firstOf[(face + 3) % 4]! + countOf[(face + 3) % 4]! - 1);
        if (k === n - 1) braces.push(story * ring + firstOf[(face + 1) % 4]!);
        if (face % 2 === 1)
          crossAt.forEach((col, i) => {
            if (ix === col || ix === col - 1) braces.push(-1 - i - story * crossAt.length);
          });
      }
      const c = bayCenter(spec, { face, u }, 0);
      const area = len * h;
      bays.push({
        face,
        story,
        y0: floorY + (stories - 1 - story) * h,
        u,
        len,
        cell: story * lid + iz * nx + ix,
        room: story * rooms + roomOfCol[ix]!,
        bearing: t.bearing.includes(face),
        glass,
        door,
        canopy: ground && t.canopy > 0 && face === 3 && (!t.canopyBays || Math.abs(k - Math.floor(n / 2)) < t.canopyBays / 2),
        braces,
        end: k === 0 || k === n - 1,
        ...(inner ? { inner } : {}),
        glassArea: glass ? glassWidth(t, face, ground, len, spec.plain) * glassOf(t, face, ground, spec.plain).height : 0,
        ...(part ? { gate: { from: part[0], to: part[1], bays: wideBays!, size: gate! } } : {}),
        doorArea: part ? (part[1] - part[0]) * gate!.height : door ? t.door.width * t.door.height : 0,
        area,
        sample: layerOf(story) + nearest(c.x, c.z),
      });
    }
  }

  const cells: RoofCell[] = [];
  for (let story = 0; story < stories; story++) for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const c = story * lid + iz * nx + ix;
      const sides = Number(ix === 0) + Number(ix === nx - 1) + Number(iz === 0) + Number(iz === nz - 1);
      const x = (ix + 0.5 - nx / 2) * dx;
      const z = (iz + 0.5 - nz / 2) * dz;
      const neighbors: number[] = [];
      if (ix > 0) neighbors.push(c - 1);
      if (ix < nx - 1) neighbors.push(c + 1);
      if (iz > 0) neighbors.push(c - nx);
      if (iz < nz - 1) neighbors.push(c + nx);
      const hvac = story === 0 && units.has(c);
      cells.push({
        story,
        y: floorY + (stories - story) * h,
        ix,
        iz,
        x,
        z,
        zone: sides >= 2 ? 0 : sides === 1 ? 1 : 2,
        room: story * rooms + roomOfCol[ix]!,
        neighbors,
        bearsOn: bays.flatMap((w, i) => (w.bearing && w.cell === c ? [i] : [])),
        hvac,
        hvacMass: hvac ? t.hvacMass[0] + rng() * (t.hvacMass[1] - t.hvacMass[0]) : 0,
        ...(story === 0 && covered.has(c) ? { covered: true as const } : {}),
        sample: nearest(x, z),
      });
    }

  const crossWalls = Array.from({ length: stories }, (_, story) =>
    crossAt.map((col) => {
      const x = (col - nx / 2) * dx;
      return { story, y0: floorY + (stories - 1 - story) * h, x, left: col - 1, right: col, sample: layerOf(story) + nearest(x, 0) };
    }),
  ).flat();

  // Metal buildings: a frame on every bay line, carrying the half bays beside it.
  const frames: Frame[] = [];
  if (t.family === "metal")
    for (let f = 0; f <= nx; f++) {
      const cols = [f - 1, f].filter((c) => c >= 0 && c < nx);
      const x = (f - nx / 2) * dx;
      frames.push({
        x,
        cols,
        bays: bays.flatMap((w, i) => (w.face % 2 === 1 && cols.includes(cells[w.cell]!.ix) ? [i] : [])),
        sample: nearest(x, 0),
      });
    }

  return { nx, nz, bays, cells, crossWalls, frames, rooms: rooms * stories, stories, floorY, samples };
}

/** The roof's height at local z (m above ground): its eaves, or up a gable's slope. */
export const roofY = (b: Pick<BlockBuilding, "height" | "rise" | "depth">, z: number): number => b.height + b.rise * Math.max(0, 1 - Math.abs(z) / (b.depth / 2));

/** Plan rectangle of a roof cell (local, m). */
export function cellRect(b: Pick<BlockBuilding, "width" | "depth" | "nx" | "nz">, c: Pick<RoofCell, "x" | "z">): { x0: number; x1: number; z0: number; z1: number } {
  const hx = b.width / b.nx / 2;
  const hz = b.depth / b.nz / 2;
  return { x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz };
}

/** The columns under a roof (Spec 22 v1.3): one at every corner of its cells that isn't on a
 *  bearing wall, with the cells it carries. It stands while any of them does. */
export function blockColumns(b: Pick<BlockBuilding, "type" | "width" | "depth" | "nx" | "nz">): { x: number; z: number; cells: number[] }[] {
  const t = BLOCK_TYPES[b.type];
  if (!t.columns) return [];
  const out: { x: number; z: number; cells: number[] }[] = [];
  const on = (face: number) => t.bearing.includes(face);
  for (let j = on(3) ? 1 : 0; j <= (on(1) ? b.nz - 1 : b.nz); j++)
    for (let i = on(2) ? 1 : 0; i <= (on(0) ? b.nx - 1 : b.nx); i++) {
      const cells: number[] = [];
      for (const iz of [j - 1, j]) for (const ix of [i - 1, i]) if (iz >= 0 && iz < b.nz && ix >= 0 && ix < b.nx) cells.push(iz * b.nx + ix);
      out.push({ x: (i / b.nx - 0.5) * b.width, z: (j / b.nz - 0.5) * b.depth, cells });
    }
  return out;
}

/**
 * The patches of standing roof the walls no longer hold (Spec 22 v1.3): cells joined edge to edge
 * are one flat plate, which needs standing walls attached on three wall lines or more, both ways
 * among them (the walls between shops run front to back). A floor is held the same way by the story
 * under it. A metal building's frames hold its own roof, and a framed building's its roof and floors.
 */
export function unbracedRoof(b: Pick<BlockBuilding, "type" | "frames" | "nx" | "bays" | "cells" | "crossWalls" | "bayState" | "cellState" | "crossDown">): number[] {
  if (b.frames.length || BLOCK_TYPES[b.type].family === "framed") return [];
  const patchOf = new Int16Array(b.cells.length).fill(-1);
  const patches: number[][] = [];
  for (let c = 0; c < b.cells.length; c++) {
    if (patchOf[c]! >= 0 || b.cellState[c]! & CELL.roof) continue;
    const patch = [c];
    patchOf[c] = patches.length;
    for (let k = 0; k < patch.length; k++)
      for (const m of b.cells[patch[k]!]!.neighbors)
        if (patchOf[m]! < 0 && !(b.cellState[m]! & CELL.roof)) {
          patchOf[m] = patches.length;
          patch.push(m);
        }
    patches.push(patch);
  }
  /** Per patch: the wall lines along the length and across it that still hold it. */
  const along = patches.map(() => new Set<number>());
  const across = patches.map(() => new Set<number>());
  b.bays.forEach((w, i) => {
    const p = patchOf[w.cell]!;
    if (p >= 0 && !(b.bayState[i]! & BAY.wall)) (w.face % 2 ? along : across)[p]!.add(w.face);
  });
  b.crossWalls.forEach((w, i) => {
    if (b.crossDown[i]) return;
    for (let c = 0; c < b.cells.length; c++) {
      const k = b.cells[c]!;
      if (patchOf[c]! >= 0 && k.story === w.story && (k.ix === w.left || k.ix === w.right)) across[patchOf[c]!]!.add(4 + i);
    }
  });
  return patches.flatMap((patch, p) => (along[p]!.size && across[p]!.size && along[p]!.size + across[p]!.size >= 3 ? [] : patch));
}
