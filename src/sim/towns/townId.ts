/** The names of generated towns, apart from what makes them: the page needs no more than that (Spec 24, Slices C and F). */
import { PATH, TOWN_TYPES } from "../../config/towns";
import type { TownType } from "../../config/towns";

/** A generated town by its type and number, and where the world's origin lies in it: at its middle, or so many steps from there, east and south. */
export type GeneratedId = `${TownType}:${number}` | `${TownType}:${number}@${number},${number}`;
/** What it is called and how many live there. */
export interface TownPlace {
  town: string;
  people: number;
}
export const isGenerated = (town: string | undefined): town is GeneratedId => town !== undefined && town.includes(":");

export function partsOf(id: GeneratedId): { type: TownType; number: number; i: number; j: number } {
  const [type, rest] = id.split(":") as [TownType, string];
  const [number, step] = rest.split("@") as [string, string | undefined];
  const [i, j] = (step ?? "0,0").split(",").map(Number) as [number, number];
  return { type, number: Number(number), i, j };
}
/** The town itself, wherever the origin lies. */
export const townOf = (id: GeneratedId): GeneratedId => id.split("@")[0] as GeneratedId;

/** The town with its origin where a path with this middle (in the town's coordinates) needs it. */
export function idFor(id: GeneratedId, middle: { x: number; z: number } | null): GeneratedId {
  const base = townOf(id);
  if (!middle) return base;
  const [i, j] = [Math.round(middle.x / PATH.step), Math.round(middle.z / PATH.step)];
  return i || j ? (`${base}@${i || 0},${j || 0}` as GeneratedId) : base;
}
/** The world's origin in the town's coordinates (m). */
export function originOf(id: string): { x: number; z: number } {
  if (!isGenerated(id)) return { x: 0, z: 0 };
  const { i, j } = partsOf(id);
  return { x: i * PATH.step, z: j * PATH.step };
}
/** A path's middle can't be farther from the town's than the plan reaches (m). */
export const reachOfTown = (type: TownType): number => TOWN_TYPES[type].half;
