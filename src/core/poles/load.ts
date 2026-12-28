/**
 * One wood pole (Spec 23): what it is made of, what the wind on it and its wires puts on it, and which part
 * gives way. Lines run along the world's x unless a pole says otherwise (`way`). Pure: no Three.js, no shared random stream.
 */
import { AIR_DENSITY, GRAVITY } from "../../config/atmosphere";
import { POLES } from "../../config/poles";
import type { PoleClass } from "../../config/poles";
import { lognormal } from "../trees/tree";

export interface PoleSpec {
  id: number;
  /** Its line, and where it stands in it from the west. */
  line: number;
  k: number;
  x: number;
  z: number;
  cls: PoleClass;
  /** Circumference at the groundline and the top (m). */
  ground: number;
  top: number;
  age: number;
  /** Share of its strength decay has taken. */
  decayed: number;
  /** Groundline moment its wood breaks at (N·m). */
  wood: number;
  /** Its draws of the calibrated capacities: N, N, N·m. */
  tie: number;
  crossArm: number;
  soil: number;
  /** Which of its conductors comes off first (0 or 2: the arm's ends). */
  loose: 0 | 2;
  /** The way its line runs, where that isn't along x: from the pole before it and on to the next (unit vectors x, z; x, z). */
  way?: readonly [number, number, number, number];
  /** What holds it against its wires' steady pull at a bend or an end: a guy to this spot, or a brace pole standing there. */
  stay?: { readonly x: number; readonly z: number; readonly brace: boolean };
}

/** Mean bending strength (Pa) of sound poles this big around at the groundline (m). */
export const meanStrength = (c: number): number => POLES.strength.mean * POLES.strength.a * Math.pow(c, POLES.strength.b);

/** Moment (N·m) a round section of circumference c breaks at with strength σ. */
export const sectionMoment = (sigma: number, c: number): number => (sigma * c * c * c) / (32 * Math.PI * Math.PI);

/** Probability that a pole this old (years) has decayed, and the share of its strength then gone. */
export const decayChance = (t: number): number => Math.min(1, POLES.decay.p[0] * Math.pow(t, POLES.decay.p[1]));
export const decayLoss = (t: number): number => Math.max(0, POLES.decay.loss[0] * t - POLES.decay.loss[1]);

export function makePole(at: Pick<PoleSpec, "id" | "line" | "k" | "x" | "z" | "cls" | "way" | "stay">, rng: () => number): PoleSpec {
  const g = POLES.girth[at.cls];
  const ground = g.ground[0] + rng() * (g.ground[1] - g.ground[0]);
  const { cov } = POLES.strength;
  // (Its mean is the standard's; a lognormal's median is mean/√(1 + COV²).)
  const sigma = lognormal(rng, meanStrength(ground) / Math.sqrt(1 + cov * cov), cov);
  const age = rng() * POLES.oldest;
  const decayed = rng() < decayChance(age) ? decayLoss(age) : 0;
  return {
    ...at,
    ground,
    top: g.top,
    age,
    decayed,
    wood: sectionMoment(sigma, ground) * (1 - decayed),
    tie: lognormal(rng, POLES.tie, POLES.cov),
    crossArm: lognormal(rng, POLES.crossArm, POLES.cov),
    soil: lognormal(rng, POLES.soil, POLES.cov),
    loose: rng() < 0.5 ? 0 : 2,
  };
}

/** Diameter (m) at height y above ground: a straight taper. */
export const diameterAt = (p: Pick<PoleSpec, "ground" | "top">, y: number): number => (p.ground + ((p.top - p.ground) * Math.min(Math.max(y, 0), POLES.height)) / POLES.height) / Math.PI;

/** Mass above ground (kg): the pole, its arm and insulators. */
export function poleMass(p: Pick<PoleSpec, "ground" | "top">): number {
  const [a, b] = [p.ground / (2 * Math.PI), p.top / (2 * Math.PI)];
  return (POLES.density * Math.PI * POLES.height * (a * a + a * b + b * b)) / 3 + POLES.arm.mass;
}

export interface PoleLoad {
  /** Groundline moment as the force that makes it times its height, along x and z (N·m). */
  mx: number;
  mz: number;
  /** Wind force of one conductor (N). */
  conductor: number;
}

/** Index of the wind sample nearest each wire. */
const AT = POLES.wires.map((w) => POLES.heights.reduce((b, h, i) => (Math.abs(h - w.y) < Math.abs(POLES.heights[b]! - w.y) ? i : b), 0));

/**
 * The wind's load on a pole that holds `held` m of its wires (half of each span), from the wind (x, z; m/s) at
 * POLES.heights. Only the wind across the line loads the wires. `armDown`: its arm's conductors hang lower. `after`:
 * how much of what it holds runs on to the next pole (m), where its line has a `way` of its own.
 */
export function poleLoad(p: Pick<PoleSpec, "ground" | "top" | "way">, wind: ArrayLike<number>, held: number, armDown = false, out: PoleLoad = { mx: 0, mz: 0, conductor: 0 }, after = held / 2): PoleLoad {
  const q = 0.5 * AIR_DENSITY;
  let mx = 0;
  let mz = 0;
  POLES.heights.forEach((h, i) => {
    const u = wind[2 * i]!;
    const w = wind[2 * i + 1]!;
    const f = q * POLES.poleCd * diameterAt(p, h) * POLES.lengths[i]! * Math.hypot(u, w) * h;
    mx += f * u;
    mz += f * w;
  });
  out.conductor = 0;
  if (p.way) {
    // Each half span by the wind across it. (The wires' steady pull at a bend is its guy's: Spec 23.)
    const [ax, az, bx, bz] = p.way;
    POLES.wires.forEach((c, k) => {
      const [u, w] = [wind[2 * AT[k]!]!, wind[2 * AT[k]! + 1]!];
      const force = (tx: number, tz: number, l: number) => {
        const v = tx * w - tz * u;
        return q * POLES.wireCd * c.d * l * v * Math.abs(v);
      };
      const [f, g] = [force(ax, az, held - after), force(bx, bz, after)];
      const [fx, fz] = [-f * az - g * bz, f * ax + g * bx];
      if (c.id === "b") out.conductor = Math.hypot(fx, fz);
      const y = armDown && c.arm ? POLES.dropped : c.y;
      mx += fx * y;
      mz += fz * y;
    });
    out.mx = mx;
    out.mz = mz;
    return out;
  }
  POLES.wires.forEach((c, k) => {
    const w = wind[2 * AT[k]! + 1]!;
    const f = q * POLES.wireCd * c.d * held * w * Math.abs(w);
    if (c.id === "b") out.conductor = Math.abs(f);
    mz += f * (armDown && c.arm ? POLES.dropped : c.y);
  });
  out.mx = mx;
  out.mz = mz;
  return out;
}

/** Tension (N) of a wire of diameter d over a gap of `l` m in a wind of `across` m/s. */
export const wireTension = (d: number, l: number, across: number): number => (0.5 * AIR_DENSITY * POLES.wireCd * d * across * across * l) / (8 * POLES.sag);

/** Do the electric wires part over this gap in this wind? */
export const wiresPart = (l: number, across: number): boolean => POLES.wires.some((w) => wireTension(w.d, l, across) > w.breaks);

/** Most the wires of a span carry before they part (N). */
export const WIRES_HOLD = POLES.wires.reduce((a, w) => a + (Number.isFinite(w.breaks) ? w.breaks : 0), 0);

/** What a pole's state is for its load: 0 whole … 4 broken (DI 24's DODs). */
export interface PoleState {
  dod: number;
  /** Its soil has given way: how far it leans and which way (rad, from +x toward +z). */
  lean: number;
  leanDir: number;
}

/** One look at a pole that stands: what this load does to it. Returns true when its wood breaks. */
export function stepPole(p: PoleSpec, s: PoleState, load: PoleLoad, extra: { x: number; z: number } = { x: 0, z: 0 }): boolean {
  const x = load.mx + extra.x;
  const z = load.mz + extra.z;
  const m = Math.hypot(x, z);
  if (load.conductor > p.tie) s.dod = Math.max(s.dod, 1);
  if (2 * load.conductor > p.crossArm) s.dod = Math.max(s.dod, 2);
  if (m > p.soil) {
    s.dod = Math.max(s.dod, 3);
    const lean = Math.min(POLES.leanMost, POLES.leanPer * (m / p.soil - 1));
    if (lean > s.lean) {
      s.lean = lean;
      s.leanDir = Math.atan2(z, x);
    }
  }
  if (m <= p.wood) return false;
  s.dod = 4;
  s.lean = 0;
  s.leanDir = Math.atan2(z, x);
  return true;
}

/** Per (m/s)² of a wind the same at every height: the largest groundline moment (across the line; N·m), and one
 *  conductor's force (N). (At a bend no wind is across both halves, so it is at most this.) */
export function loadPerSpeed(p: Pick<PoleSpec, "ground" | "top">, held: number): { m: number; c: number } {
  const L = poleLoad({ ground: p.ground, top: p.top }, Float64Array.from({ length: 2 * POLES.heights.length }, (_, i) => i % 2), held);
  return { m: L.mz, c: L.conductor };
}

/** The lowest wind (m/s at the wires) that could do anything new to it. */
export function nextWind(p: PoleSpec, s: PoleState, held: number, per = loadPerSpeed(p, held)): number {
  let u2 = p.wood / per.m;
  // (Once its soil has gone, any stronger wind leans it more.)
  u2 = Math.min(u2, (p.soil * (1 + s.lean / POLES.leanPer)) / per.m);
  if (s.dod < 1) u2 = Math.min(u2, p.tie / per.c);
  if (s.dod < 2) u2 = Math.min(u2, p.crossArm / (2 * per.c));
  return Math.sqrt(u2);
}

/** Half a broken pole's weight pulling along the line at the wires' height: the moment on a neighbor (N·m). */
export const hangingPull = (mass: number): number => (mass * GRAVITY * POLES.arm.y) / 2;
