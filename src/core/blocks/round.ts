/**
 * Bins and silos (Spec 25, Round buildings): their shape as one list of planes, which the debris, the
 * colliders and the drawing all take, and what the wind does to them: a bin's wall buckles, its roof lifts
 * off, it goes over and folds up; a silo loses its cap, its empty part and its full one.
 */
import { GRAVITY } from "../../config/atmosphere";
import { BLOCK_TYPES, ROUND } from "../../config/blockTypes";
import type { RigidShape } from "../../config/debris";
import { PLATE } from "../../config/structure";
import type { Plane } from "../impact/envelope";
import type { Vec3 } from "../math/vec";
import { BAY, CELL } from "./types";
import type { BlockBuilding, BlockSpec, BlockSurface } from "./types";

type Typed = Pick<BlockSpec, "type">;
type Shaped = Pick<BlockBuilding, "type" | "width" | "height" | "storyHeight" | "stories" | "cellState" | "bayState" | "dent" | "fill">;

export const isRound = (b: Typed): boolean => BLOCK_TYPES[b.type].round !== undefined;
export const isBin = (b: Typed): boolean => BLOCK_TYPES[b.type].round?.kind === "bin";

/** Height of a block's story (m): its type's, or a bin's own wall. */
export const storyOf = (b: Pick<BlockSpec, "type" | "wall">): number => b.wall ?? BLOCK_TYPES[b.type].height;
/** Its roof's top over the eaves (m). */
export function riseOf(b: Pick<BlockSpec, "type" | "width" | "depth">): number {
  const t = BLOCK_TYPES[b.type];
  return t.round ? t.round.roof.at(-1)![1] * (b.width / 2) : ((t.pitch ?? 0) * b.depth) / 2;
}

/** A plan for one: as deep as it is wide, a bin's wall, and how full it is. Its own draws. */
export function drawRound(spec: BlockSpec, rng: () => number): void {
  const r = BLOCK_TYPES[spec.type].round!;
  const between = (a: number, b: number) => a + rng() * (b - a);
  spec.depth = spec.width;
  if (r.kind === "silo") {
    // Whole levels, one empty and one full at least.
    const n = spec.stories!;
    spec.fill = Math.min(n - 1, Math.max(1, Math.round(n * between(ROUND.silage[0], ROUND.silage[1])))) / n;
    return;
  }
  spec.wall = Math.min(between(r.wall![0], r.wall![1]), r.tall! * spec.width);
  const [u, v] = [rng(), rng()];
  spec.fill = u < ROUND.empty ? 0 : u < ROUND.empty + ROUND.part ? ROUND.partial[0] + v * (ROUND.partial[1] - ROUND.partial[0]) : ROUND.full;
  if (rng() < (r.loose ?? 0)) spec.unbolted = true;
}

// ------------------------------------------------------------------------------------------------
// Shape. Plane ids: 0–3 and 5–16 the sides, 4 the ground (`clipSolid`), from 17 on the roof's slopes (or
// the open top), and last the dent.

const N = ROUND.sides;
const STEP = (2 * Math.PI) / N;
export const ROUND_ROOF = N + 1;
const planeOf = (side: number): number => (side < 4 ? side : side + 1);
/** The way a side faces, about +Y from local +X toward +Z (rad). */
export const sideAngle = (side: number): number => side * STEP;
/** The side that faces a local direction. */
export const sideAt = (x: number, z: number): number => ((Math.round(Math.atan2(z, x) / STEP) % N) + N) % N;
/** The face (0–3: +X, +Z, −X, −Z) a local direction lies in: a quarter of the wall. */
const quarterAt = (x: number, z: number): number => (Math.abs(x) >= Math.abs(z) ? (x >= 0 ? 0 : 2) : z >= 0 ? 1 : 3);

export const roofOn = (b: Pick<BlockBuilding, "cellState">): boolean => !(b.cellState[0]! & CELL.roof);
/** Top of the grain or silage in it (m). */
export const fillY = (b: Pick<BlockBuilding, "height" | "fill">): number => (b.fill ?? 0) * b.height;
/** What lies in it as a floor (m; 0: its pad): grain or silage, while anything holds it in. */
export const heapTop = (b: Shaped): number => Math.min(fillY(b), wallTop(b));
/** Is a local point over its open middle? */
export function inRound(b: Pick<BlockBuilding, "width">, x: number, z: number): boolean {
  const R = (b.width / 2) * Math.cos(STEP / 2);
  return x * x + z * z < R * R;
}
/** Top of the wall that stands (m): a silo's levels go from the top. */
export function wallTop(b: Shaped): number {
  let k = 0;
  while (k < b.stories && b.bayState[k * 4]! & BAY.wall) k++;
  return (b.stories - k) * b.storyHeight;
}

function buildPlanes(b: Shaped): Plane[] {
  const R = b.width / 2;
  const inner = R * Math.cos(STEP / 2);
  const top = wallTop(b);
  const out: Plane[] = [];
  const side = (k: number): Plane => ({ n: { x: Math.cos(sideAngle(k)), y: 0, z: Math.sin(sideAngle(k)) }, d: inner });
  for (let k = 0; k < N; k++) {
    if (k === 4) out.push({ n: { x: 0, y: -1, z: 0 }, d: 0 });
    out.push(side(k));
  }
  if (roofOn(b)) {
    const { roof } = BLOCK_TYPES[b.type].round!;
    for (let i = 1; i < roof.length; i++) {
      const [r0, y0] = roof[i - 1]!;
      const [r1, y1] = roof[i]!;
      // A band's slopes lie on the polygon's sides: up by `up` for each meter in.
      const up = ((y1 - y0) * R) / ((r0 - r1) * inner);
      const m = Math.hypot(1, up);
      for (let k = 0; k < N; k++) {
        const { n } = side(k);
        out.push({ n: { x: (n.x * up) / m, y: 1 / m, z: (n.z * up) / m }, d: (up * r0 * inner + b.height + y0 * R) / m });
      }
    }
  } else out.push({ n: { x: 0, y: 1, z: 0 }, d: top });
  if (b.dent >= 0) {
    // Leaning in from the grain (or the pad) to the eave.
    const y0 = Math.min(fillY(b), b.height - 0.5);
    const lean = (ROUND.dent * R) / (b.height - y0);
    const m = Math.hypot(1, lean);
    const { n } = side(b.dent);
    out.push({ n: { x: n.x / m, y: lean / m, z: n.z / m }, d: (inner + lean * y0) / m });
  }
  return out;
}

const planeCache = new WeakMap<object, { key: number; planes: Plane[] }>();
/** The solid it is now, as planes in its own frame. */
export function roundPlanes(b: Shaped): Plane[] {
  const key = wallTop(b) * 64 + (b.dent + 1) * 2 + (roofOn(b) ? 1 : 0);
  const had = planeCache.get(b);
  if (had?.key === key) return had.planes;
  const planes = buildPlanes(b);
  planeCache.set(b, { key, planes });
  return planes;
}

/** What stands at a local point of one of its planes. */
export function roundSurfaceAt(b: BlockBuilding, plane: number, l: Vec3): BlockSurface {
  if (b.rolledAt >= 0 || plane === 4) return OPEN;
  const roof = plane >= ROUND_ROOF && !(b.dent >= 0 && plane === roundPlanes(b).length - 1);
  if (roof || l.y > b.height + 1e-6) return roofOn(b) ? { kind: "roof", index: 0 } : OPEN;
  const i = roundBayAt(b, l);
  return b.bayState[i]! & BAY.wall ? OPEN : { kind: "wall", index: i };
}
const OPEN: BlockSurface = { kind: "opening", index: -1 };

/** The quarter of the wall at a local point. */
export function roundBayAt(b: Pick<BlockBuilding, "stories" | "storyHeight">, l: Vec3): number {
  const story = b.stories - 1 - Math.min(b.stories - 1, Math.max(0, Math.floor(l.y / b.storyHeight)));
  return story * 4 + quarterAt(l.x, l.z);
}

export interface RoundFace {
  plane: number;
  /** Its corners in order (local, m). */
  pts: Vec3[];
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
/** The part of a flat polygon with n · p ≤ d. */
export function clipPolygon(pts: readonly Vec3[], n: Vec3, d: number): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const c = pts[(i + 1) % pts.length]!;
    const p = dot(n, a) - d;
    const q = dot(n, c) - d;
    if (p <= 1e-9) out.push(a);
    if ((p < -1e-9 && q > 1e-9) || (p > 1e-9 && q < -1e-9)) {
      const t = p / (p - q);
      out.push({ x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t, z: a.z + (c.z - a.z) * t });
    }
  }
  return out;
}

/** The faces of a convex solid given by its planes, counterclockwise from outside. */
export function facesOf(planes: readonly Plane[]): RoundFace[] {
  const out: RoundFace[] = [];
  planes.forEach(({ n, d }, plane) => {
    const u: Vec3 = Math.abs(n.y) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
    const k = dot(u, n);
    const m = Math.sqrt(1 - k * k);
    const a = { x: (u.x - k * n.x) / m, y: (u.y - k * n.y) / m, z: (u.z - k * n.z) / m };
    const c = { x: n.y * a.z - n.z * a.y, y: n.z * a.x - n.x * a.z, z: n.x * a.y - n.y * a.x };
    const at = (s: number, t: number): Vec3 => ({ x: n.x * d + 100 * (s * a.x + t * c.x), y: n.y * d + 100 * (s * a.y + t * c.y), z: n.z * d + 100 * (s * a.z + t * c.z) });
    let pts = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    for (let j = 0; j < planes.length && pts.length > 2; j++) if (j !== plane) pts = clipPolygon(pts, planes[j]!.n, planes[j]!.d);
    if (pts.length > 2) out.push({ plane, pts });
  });
  return out;
}

/** The different corners of some faces, as x, y, z after each other. */
export function cornersOf(faces: readonly RoundFace[]): number[] {
  const seen = new Set<string>();
  const out: number[] = [];
  for (const { pts } of faces)
    for (const p of pts) {
      const key = `${Math.round(p.x * 1e3)},${Math.round(p.y * 1e3)},${Math.round(p.z * 1e3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p.x, p.y, p.z);
    }
  return out;
}

// ------------------------------------------------------------------------------------------------
// Weights.

/** A bin's sheet (m). */
export const sheetOf = (b: Pick<BlockSpec, "type" | "width">): number => BLOCK_TYPES[b.type].round!.sheet!.find(([w]) => b.width <= w)![1];
/** Wall weight (kg/m²). */
export const wallMassPerArea = (b: Pick<BlockSpec, "type" | "width">): number => {
  const t = BLOCK_TYPES[b.type];
  return t.round!.kind === "silo" ? t.wallWeight / GRAVITY : ROUND.steel * ROUND.lap * sheetOf(b) + (t.round!.stiffened ? ROUND.stiffenerMass : 0);
};
export const roundWallMass = (b: Pick<BlockBuilding, "type" | "width">, high: number): number => wallMassPerArea(b) * Math.PI * b.width * high;
export const roundRoofMass = (b: Pick<BlockBuilding, "type" | "width">): number => (BLOCK_TYPES[b.type].round!.kind === "silo" ? ROUND.capMass : ROUND.roofMass) * (Math.PI / 4) * b.width ** 2;
/** What stands of it (kg), its contents left out. */
export const roundMass = (b: BlockBuilding): number => roundWallMass(b, wallTop(b)) + (roofOn(b) ? roundRoofMass(b) : 0);
export const boltCount = (b: Pick<BlockSpec, "width">): number => Math.round((Math.PI * b.width) / ROUND.spacing);

// ------------------------------------------------------------------------------------------------
// Wind.

/** Pressure on a round wall, positive inward, at `theta` from the windward side (EN 1993-4-1 C.1; `slim`: height over width). */
export function wallCp(theta: number, slim: number): number {
  const k = 1 / Math.max(0.5, slim);
  return -0.54 + 0.16 * k + (0.28 + 0.04 * k) * Math.cos(theta) + (1.04 - 0.2 * k) * Math.cos(2 * theta) + (0.36 - 0.05 * k) * Math.cos(3 * theta) - (0.14 - 0.05 * k) * Math.cos(4 * theta);
}
/** Drag on its outline: only the first cosine pushes it along. */
export const wallDrag = (slim: number): number => (Math.PI / 2) * (0.28 + 0.04 / Math.max(0.5, slim));
/** Lift on its cone, of its plan. */
export const roofLift = (slim: number): number => ROUND.lift[0] + (ROUND.lift[1] - ROUND.lift[0]) * Math.min(1, Math.max(0, (slim - 0.5) / 0.5));

/**
 * The even outside pressure (Pa) that buckles a corrugated wall `h` high, of radius `r` and sheet `t`, held round at both ends: the
 * least over its waves round the wall (EN 1993-4-1 § 5.3.4.5, stiffnesses § 4.4; its x runs up the wall). `stiffened`: with a commercial bin's uprights.
 */
export function bucklingPressure(h: number, r: number, t: number, stiffened = false): number {
  const { E, G, nu, wave: l, depth: d } = ROUND;
  const s = stiffened ? { ...ROUND.stiffener, at: ROUND.spacing } : { A: 0, I: 0, e: 0, J: 0, at: 1 };
  const k = 1 + (Math.PI * d) ** 2 / (4 * l * l);
  // Across the waves it folds easily and bends easily; along them it is stiff in both.
  const Cx = (2 * E * t ** 3) / (3 * d * d);
  const Cy = E * t * k;
  const Dx = (E * t ** 3) / (12 * (1 - nu * nu) * k);
  const Dy = 0.13 * E * t * d * d;
  const Dxy = ((G * t ** 3) / 12) * k;
  const C11 = Cx + (E * s.A) / s.at;
  const C22 = Cy;
  const C12 = nu * Math.sqrt(Cx * Cy);
  const C33 = (G * t) / k;
  const C14 = (s.e * E * s.A) / (r * s.at);
  const C44 = (Dx + (E * s.I) / s.at + (E * s.A * s.e * s.e) / s.at) / (r * r);
  const C55 = Dy / (r * r);
  const C45 = (nu * Math.sqrt(Dx * Dy)) / (r * r);
  const C66 = (Dxy + (0.5 * G * s.J) / s.at) / (r * r);
  let best = Infinity;
  for (let j = 2; j <= 40; j++) {
    const w2 = ((Math.PI * r) / (j * h)) ** 2;
    const a = C12 + j * j * w2 * C14;
    const A1 = j ** 4 * (w2 * w2 * C44 + 2 * w2 * (C45 + C66) + C55) + C22;
    const A2 = 2 * w2 * (C12 + C33) * C22 * a - (w2 * C11 + C33) * C22 * C22 - w2 * (C22 + w2 * C33) * a * a;
    const A3 = (w2 * C11 + C33) * (C22 + w2 * C33) - w2 * (C12 + C33) ** 2;
    best = Math.min(best, (A1 + A2 / A3) / (r * j * j));
  }
  return best;
}

const criticals = new WeakMap<object, number>();
/** The same for a bin as it stands, above its grain (Pa). */
export function binCritical(b: Pick<BlockBuilding, "type" | "width" | "height" | "fill">): number {
  let p = criticals.get(b);
  if (p === undefined) criticals.set(b, (p = bucklingPressure(Math.max(0.5, b.height - fillY(b)), b.width / 2, sheetOf(b), BLOCK_TYPES[b.type].round!.stiffened)));
  return p;
}

export interface RoundCheck {
  /** Load for each Pa of velocity pressure, and what it can take (Pa). */
  load: number;
  capacity: number;
}

export function buckleCheck(b: BlockBuilding): RoundCheck {
  const on = roofOn(b);
  return { load: 1 + (on ? 0 : ROUND.openSuction), capacity: b.capBuckle * binCritical(b) * (on ? 1 : ROUND.openStrength) };
}

/** Its roof (a silo's cap) off: lift against its fasteners and its weight. */
export function roofCheck(b: BlockBuilding): RoundCheck {
  const weight = (roundRoofMass(b) * GRAVITY) / ((Math.PI / 4) * b.width ** 2);
  return { load: roofLift(b.height / b.width), capacity: b.capRoof[0]! * (b.dent >= 0 ? ROUND.dentRoof : 1) + weight };
}

/** What the grain holds of its wall by friction (N). */
export const grainGrip = (b: Pick<BlockBuilding, "width" | "height" | "fill">): number => 0.5 * ROUND.grip * ROUND.grain * GRAVITY * fillY(b) ** 2 * Math.PI * b.width;

/** Over its leeward edge: drag and the roof's lift against weight, bolts and grain, as pressures on its outline at half its height. */
export function overCheck(b: BlockBuilding): RoundCheck {
  const [D, H, R] = [b.width, b.height, b.width / 2];
  const lever = (D * H * H) / 2;
  const slim = H / D;
  const lift = roofOn(b) ? (roofLift(slim) * Math.PI * R ** 3) / lever : 0;
  return { load: (b.dent >= 0 ? ROUND.dentDrag : wallDrag(slim)) + lift, capacity: ((roundMass(b) * GRAVITY + b.capTies + grainGrip(b)) * R) / lever };
}

/** Folded as it comes down: energy per kg against `capUnit.wreck`, as a mobile home's break-ups. */
export function foldCheck(b: BlockBuilding): RoundCheck {
  const [D, H] = [b.width, b.height];
  const rise = Math.hypot(D, H) / 2 - H / 2;
  return { load: looseDrag(b), capacity: Math.max(0, ((b.capUnit.wreck - GRAVITY * rise) * 2 * roundMass(b)) / ((D + H) * D * H)) };
}

/** What a loose bin's wall takes up on its way (J/kg): rolled `far` m on the ground, and knocked from the energy `was` to `now` (J/kg). At `capUnit.wreck`
 *  it folds. */
export const wornBy = (far: number, was: number, now: number): number => ROUND.flex * GRAVITY * far + (was - now > ROUND.knock ? was - now : 0);

/** A silo's empty part over its edge at the silage's level. */
export function emptyCheck(b: BlockBuilding): RoundCheck {
  const h = b.height - fillY(b);
  const weight = (roundWallMass(b, h) + (roofOn(b) ? roundRoofMass(b) : 0)) * GRAVITY;
  return { load: ROUND.siloDrag, capacity: (b.capWall[0]! * weight) / (h * h) };
}

/** Is a silo's empty part down? */
export const emptyDown = (b: Pick<BlockBuilding, "bayState">): boolean => (b.bayState[0]! & BAY.wall) !== 0;
/** The first level that is full of silage, from the top. */
export const fullFrom = (b: Pick<BlockBuilding, "stories" | "fill">): number => b.stories - Math.round((b.fill ?? 0) * b.stories);

/** What can happen to it next, whatever the wind's direction. */
export function roundChecks(b: BlockBuilding): { part: "roof" | "buckle" | "roll" | "wreck" | "wall" | "foot"; check: RoundCheck }[] {
  const out: ReturnType<typeof roundChecks> = [];
  if (isBin(b)) {
    if (b.rolledAt >= 0) return b.lost.wreck ? [] : [{ part: "wreck", check: foldCheck(b) }];
    if (b.dent < 0) out.push({ part: "buckle", check: buckleCheck(b) });
    if (roofOn(b)) out.push({ part: "roof", check: roofCheck(b) });
    out.push({ part: "roll", check: overCheck(b) });
    return out;
  }
  if (roofOn(b)) out.push({ part: "roof", check: roofCheck(b) });
  if (!emptyDown(b)) out.push({ part: "wall", check: emptyCheck(b) });
  else if (!b.lost.foot) out.push({ part: "foot", check: { load: 1, capacity: b.capFoot } });
  return out;
}

/** The least velocity pressure at which anything of it can fail (Pa). */
export const roundScreen = (b: BlockBuilding): number => roundChecks(b).reduce((q, { check }) => Math.min(q, check.capacity / check.load), Infinity);

/** Its degree of damage (Canada's C-5). */
export function roundDod(b: Pick<BlockBuilding, "type" | "lost" | "unbolted">): number {
  const { lost } = b;
  if (!isBin(b)) return lost.foot ? 3 : lost.wall ? 2 : lost.roof ? 1 : 0;
  if (lost.roof || (lost.roll && !b.unbolted)) return 2;
  return lost.roll || lost.buckle ? 1 : 0;
}

// ------------------------------------------------------------------------------------------------
// Loose.

/** How high its body's middle is while it stands (m). */
export function bodyMid(b: BlockBuilding): number {
  const walls = roundWallMass(b, b.height);
  const roof = roofOn(b) ? roundRoofMass(b) : 0;
  return (walls * (b.height / 2) + roof * (b.height + b.rise / 3)) / (walls + roof);
}

/** A point of the standing bin where it is once folded, about its body's middle: flat across the dent. */
export function folded(b: Pick<BlockBuilding, "dent">, p: Vec3): Vec3 {
  const [thin, wide, long] = ROUND.fold;
  const a = sideAngle(Math.max(0, b.dent));
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const u = (p.x * c + p.z * s) * thin;
  const v = (p.z * c - p.x * s) * wide;
  return { x: u * c - v * s, y: p.y * long, z: u * s + v * c };
}

/** Its drag from the side once it is loose: a caved-in wall catches the wind as it did standing. */
const looseDrag = (b: Pick<BlockBuilding, "dent">): number => (b.dent >= 0 ? ROUND.dentDrag : ROUND.bodyDrag);

/** Its faces about its body's middle, as it lies loose. */
export function bodyFaces(b: BlockBuilding): RoundFace[] {
  const mid = bodyMid(b);
  const fold = b.lost.wreck > 0;
  return facesOf(roundPlanes(b)).map(({ plane, pts }) => ({ plane, pts: pts.map((p) => (fold ? folded(b, { ...p, y: p.y - mid }) : { ...p, y: p.y - mid })) }));
}

/** The rigid body it is loose: outline (m), mass, and what makes it no box. */
export function looseBody(b: BlockBuilding): { dims: [number, number, number]; mass: number; shape: RigidShape } {
  const hull = cornersOf(bodyFaces(b));
  const mass = roundMass(b);
  const span = (k: number) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = k; i < hull.length; i += 3) [lo, hi] = [Math.min(lo, hull[i]!), Math.max(hi, hull[i]!)];
    return hi - lo;
  };
  const dims: [number, number, number] = [span(0), span(2), span(1)];
  const [L, W, T] = dims;
  if (b.lost.wreck) {
    // A thick crumpled sheet: as a box of its mass. (Its flat side turned by the dent: the outline's sizes share it.)
    const [thin, wide, long] = ROUND.fold;
    const [x, z, y] = [thin * b.width, wide * b.width, long * b.height];
    const a = sideAngle(Math.max(0, b.dent));
    const [c2, s2] = [Math.cos(a) ** 2, Math.sin(a) ** 2];
    const [Iu, Iv, Iy] = [(mass / 12) * (z * z + y * y), (mass / 12) * (x * x + y * y), (mass / 12) * (x * x + z * z)];
    return { dims, mass, shape: { hull, inertia: [Iu * c2 + Iv * s2, Iy, Iu * s2 + Iv * c2], plates: [(z * c2 + x * s2) * y, x * z, (z * s2 + x * c2) * y], roll: 0, lift: 0 } };
  }
  const walls = roundWallMass(b, b.height);
  const roof = roofOn(b) ? roundRoofMass(b) : 0;
  const R = b.width / 2;
  // A hoop's and a disc's, the roof's middle and the wall's off the body's own.
  const mid = bodyMid(b);
  const across = walls * (R * R / 2 + b.height ** 2 / 12 + (mid - b.height / 2) ** 2) + roof * (R * R / 4 + (b.height + b.rise / 3 - mid) ** 2);
  // (The plate model has a force coefficient of its own.)
  const side = (looseDrag(b) / PLATE.normalCoeff) * b.width * b.height;
  return { dims, mass, shape: { hull, inertia: [across, walls * R * R + (roof * R * R) / 2, across], plates: [side, (ROUND.endDrag / PLATE.normalCoeff) * Math.PI * R * R, side], roll: R, lift: roof ? roofLift(b.height / b.width) * Math.PI * R * R : 0 } };
}
