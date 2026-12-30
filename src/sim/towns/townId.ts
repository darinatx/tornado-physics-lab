/** The names of generated towns, apart from what makes them: the page needs no more than that (Spec 24, Slice C). */
import type { TownType } from "../../config/towns";

/** A generated town's name: its type and number. */
export type GeneratedId = `${TownType}:${number}`;
/** What it is called and how many live there. */
export interface TownPlace {
  town: string;
  people: number;
}
export const isGenerated = (town: string | undefined): town is GeneratedId => town !== undefined && town.includes(":");
