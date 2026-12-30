/** The tornado's path on a town's map (Spec 24, TOWN-27): where it lies, and what moving it or pulling an end makes of it. Pure; the town's coordinates. */
import { TOWN_MAP } from "../../config/townMap";
import { PATH, USE } from "../../config/towns";
import type { Age, Use } from "../../config/towns";
import type { Vec2 } from "../../core/math/vec";
import { headingDir, matureFor, pathBetween, pathLength, pathSpan, placeAt } from "../../core/storm/path";
import type { PathTiming } from "../../core/storm/path";
import type { DamageEdges } from "../../sim/damageWidth";
import { startBefore } from "../../sim/towns/start";
import type { TownMapData } from "../../sim/towns/mapData";
import { homesOn } from "../../sim/towns/homesOn";

export type Timing = PathTiming & { heading: number };
/** Where its middle was put; null: as the town has it. */
export type Middle = Vec2 | null;

export interface PathLine {
  start: Vec2;
  end: Vec2;
  middle: Vec2;
  /** m, and s on the ground. */
  length: number;
  seconds: number;
}
type Land = Pick<TownMapData, "outside" | "middle" | "n" | "c" | "x0" | "z0" | "cells">;

export function pathLine(t: Land, p: Timing, middle: Middle): PathLine {
  const span = pathSpan(p.heading, p);
  const start = middle || !t.outside ? { x: (middle?.x ?? 0) - span.x / 2, z: (middle?.z ?? 0) - span.z / 2 } : startBefore(t, t.middle, headingDir(p.heading), pathLength(p) / 2);
  return { start, end: { x: start.x + span.x, z: start.z + span.z }, middle: { x: start.x + span.x / 2, z: start.z + span.z / 2 }, length: pathLength(p), seconds: p.tUp + p.tMature + p.tRope };
}

/** The time at full strength (s) for a path of about this length: within what a path may have. */
export function matureOf(length: number, p: PathTiming): number {
  const [least, most] = [matureFor(PATH.least, p), matureFor(PATH.most, p)];
  return Math.max(PATH.mature, Math.min(Math.floor(most), Math.max(Math.ceil(least), Math.round(matureFor(length, p)))));
}
/** The same time, cut back if the path is longer than one may be. */
export const cutBack = (p: PathTiming): number => (pathLength(p) > PATH.most ? matureOf(PATH.most, p) : p.tMature);

/** The middle stays over the town's plan. */
export const within = (m: Vec2, half: number): Vec2 => ({ x: Math.min(half, Math.max(-half, m.x)), z: Math.min(half, Math.max(-half, m.z)) });

/** One end pulled to a place, the other staying where it is. */
export function pulled(line: PathLine, end: "start" | "end", to: Vec2, p: Timing): { heading: number; tMature: number; middle: Vec2 } {
  const v = end === "end" ? { x: to.x - line.start.x, z: to.z - line.start.z } : { x: line.end.x - to.x, z: line.end.z - to.z };
  const want = pathBetween(v, p);
  const tMature = matureOf(want.length, p);
  const heading = (Math.round(want.heading * 10) / 10) % 360;
  const span = pathSpan(heading, { ...p, tMature });
  const [from, side] = end === "end" ? [line.start, 0.5] : [line.end, -0.5];
  return { heading, tMature, middle: { x: from.x + side * span.x, z: from.z + side * span.z } };
}

/** Which part of the path is under a place on the page; its ends first. `half`: half the damage's width there (px): all of it is the path, unless one has come so close that it
 *  fills the picture. */
export function partAt(start: { x: number; y: number }, end: { x: number; y: number }, x: number, y: number, finger: boolean, half = 0): "path" | "start" | "end" | null {
  const k = Number(finger);
  const [a, b] = [Math.hypot(x - start.x, y - start.y), Math.hypot(x - end.x, y - end.y)];
  if (Math.min(a, b) <= TOWN_MAP.grabEnd[k]!) return b <= a ? "end" : "start";
  const [dx, dy] = [end.x - start.x, end.y - start.y];
  const u = Math.min(1, Math.max(0, ((x - start.x) * dx + (y - start.y) * dy) / Math.max(1, dx * dx + dy * dy)));
  return Math.hypot(x - start.x - u * dx, y - start.y - u * dy) <= Math.max(TOWN_MAP.grabPath[k]!, Math.min(TOWN_MAP.grabMost, half)) ? "path" : null;
}

/** Places along the track with the damage's edges there (m to its left and right). */
export interface Station extends Vec2 {
  t: number;
  left: Vec2;
  right: Vec2;
}
/** The track from its start, with the damage's outline; its times are those of `edges` and at least every `step` s between them. */
export function stations(start: Vec2, p: Timing, edges: readonly DamageEdges[], step = 60): Station[] {
  const life = p.tUp + p.tMature + p.tRope;
  const times = new Set<number>([0, life]);
  for (const e of edges) if (e.t < life) times.add(e.t);
  for (let k = 1; k < 8; k++) times.add(p.tUp + p.tMature + (k * p.tRope) / 8);
  for (let t = step; t < life; t += step) times.add(t);
  const d = headingDir(p.heading);
  const side = (t: number): [number, number] => {
    const k = edges.findIndex((e) => e.t >= t);
    const b = edges[k] ?? { t: life, left: 0, right: 0 };
    const a = k > 0 ? edges[k - 1]! : k < 0 && edges.length ? edges[edges.length - 1]! : { t: 0, left: 0, right: 0 };
    const u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    return [a.left + u * (b.left - a.left), a.right + u * (b.right - a.right)];
  };
  return [...times].sort((a, b) => a - b).map((t) => {
    const o = placeAt(t, p.heading, p);
    const [x, z] = [start.x + o.x, start.z + o.z];
    const [l, r] = side(t);
    // (Left of the way it goes is (d.z, −d.x).)
    return { t, x, z, left: { x: x + l * d.z, z: z - l * d.x }, right: { x: x - r * d.z, z: z + r * d.x } };
  });
}

const SIDES = ["east", "northeast", "north", "northwest", "west", "southwest", "south", "southeast"] as const;
/** What part of town a place is in, in words; null: the fields. */
export function partOf(t: TownMapData, x: number, z: number): string | null {
  const [i, j] = [Math.floor((x - t.x0) / t.c), Math.floor((z - t.z0) / t.c)];
  const use = i < 0 || j < 0 || i >= t.n || j >= t.n ? USE.none : t.use[j * t.n + i];
  if (use === USE.none) return null;
  if (use === USE.downtown) return "downtown";
  let c = t.centers[0]!;
  for (const o of t.centers) if (Math.hypot(o.x - x, o.z - z) < Math.hypot(c.x - x, c.z - z)) c = o;
  if (!c.main && c.name) return c.name;
  const [dx, dz] = [x - c.x, z - c.z];
  return `the ${SIDES[(Math.round(Math.atan2(-dz, dx) / (Math.PI / 4)) + 8) % 8]!} side`;
}

/** A part of town is named if the path runs through it for so long (m). */
const FACTS = { part: 700 } as const;
export interface PathFacts {
  /** Homes within the damage's width, about. */
  homes: number;
  /** The parts of town it crosses, in the order it comes to them. */
  parts: string[];
}
/** From the plan alone: homes by the land's homes a km². `step`: m between the places looked at. */
export function factsOf(t: TownMapData, line: readonly Station[], step = 80): PathFacts {
  let homes = 0;
  // How far it runs through each part, in the order it comes to them; one it only touches isn't worth a word.
  const far = new Map<string, number>();
  const see = (p: string | null, m: number) => {
    if (p) far.set(p, (far.get(p) ?? 0) + m);
  };
  for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1]!, line[k]!];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.round(L / step));
    for (let e = 0; e < n; e++) {
      const u = (e + 0.5) / n;
      const mix = (p: Vec2, q: Vec2): Vec2 => ({ x: p.x + u * (q.x - p.x), z: p.z + u * (q.z - p.z) });
      const [l, m, r] = [mix(a.left, b.left), mix(a, b), mix(a.right, b.right)];
      see(partOf(t, m.x, m.z), L / n);
      const wide = Math.hypot(r.x - l.x, r.z - l.z);
      if (wide < 1) continue;
      const rows = Math.max(1, Math.round(wide / step));
      for (let q = 0; q < rows; q++) {
        const v = (q + 0.5) / rows;
        const [x, z] = [l.x + v * (r.x - l.x), l.z + v * (r.z - l.z)];
        const [i, j] = [Math.floor((x - t.x0) / t.c), Math.floor((z - t.z0) / t.c)];
        if (i < 0 || j < 0 || i >= t.n || j >= t.n) continue;
        const use = t.use[j * t.n + i] as Use;
        if (use === USE.downtown) see("downtown", FACTS.part);
        homes += (homesOn(use, t.age[j * t.n + i] as Age) * (L / n) * (wide / rows)) / 1e6;
      }
    }
  }
  const most = Math.max(0, ...far.values());
  return { homes, parts: [...far].filter(([, m]) => m >= Math.min(FACTS.part, most)).map(([p]) => p) };
}
