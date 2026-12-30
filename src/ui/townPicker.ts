/** Which town stands in the tornado's way (Spec 24, TOWN-16): a type, New town, and the number that brings a town back. The choosing itself, without the panel. */
import type { TownType } from "../config/towns";
import type { TownId } from "../sim/mixedTown";
import { isGenerated } from "../sim/towns/townId";
import type { GeneratedId, TownPlace } from "../sim/towns/townId";

/** What the Town control lists: the towns made by number first, then the two that were planned by hand. */
export const TOWN_OPTIONS: Readonly<Record<string, TownType | "mixed" | "houses">> = {
  "Farm country": "rural",
  "Small town": "small",
  "Medium city": "medium",
  "Large metro": "large",
  "Major metro": "major",
  "Mixed town": "mixed",
  "Houses only": "houses",
};
const TYPES: ReadonlySet<string> = new Set<TownType>(["rural", "small", "medium", "large", "major"]);
const isType = (v: string): v is TownType => TYPES.has(v);

/** The highest number a town can have. */
export const TOWN_NUMBERS = 999_999;
/** New towns get one that is easily written down. */
const EASY = 9999;

const NOTES: Readonly<Record<string, string>> = {
  rural: "Farmland, a few farmsteads and a hamlet where two highways cross. Barns and grain bins are only drawn so far: the storm passes through them.",
  small: "A whole small town with the farms round it. Barns and grain bins are only drawn so far: the storm passes through them.",
  medium: "The whole city at its real size. So far only homes and streets are built: land for shops, apartments, offices, schools and industry is still empty.",
  mixed: "Houses round a shopping strip and an industrial edge, planned by hand.",
  houses: "Homes everywhere, planned by hand.",
};

export interface TownChoice {
  type: TownType | "mixed" | "houses";
  number: number;
}

/** A whole number a town can have, from whatever was typed; null: that is none. */
export function numberOf(typed: unknown): number | null {
  const n = typeof typed === "string" ? (/^\s*\d+\s*$/.test(typed) ? Number(typed) : NaN) : Number(typed);
  return Number.isFinite(n) && n >= 1 ? Math.min(TOWN_NUMBERS, Math.floor(n)) : null;
}
export const idOf = (c: TownChoice): TownId => (isType(c.type) ? (`${c.type}:${c.number}` as GeneratedId) : c.type);
export function choiceOf(id: TownId, number = 1): TownChoice {
  if (!isGenerated(id)) return { type: id, number };
  const [type, n] = id.split(":");
  return { type: type as TownType, number: Number(n) };
}
/** Whether it is made by number: New town and the number belong to those alone. */
export const byNumber = (c: TownChoice): boolean => isType(c.type);
/** Another town of the same type. `u`: a number from 0 to 1. */
export function another(c: TownChoice, u: number): TownChoice {
  const n = 1 + Math.floor(Math.min(u, 1 - 1e-9) * (EASY - 1));
  return { ...c, number: n >= c.number && c.number <= EASY ? n + 1 : n };
}
export const noteOf = (c: TownChoice): string => NOTES[c.type] ?? NOTES.medium!;
/** What stands there: its name once it is known. */
export function titleOf(c: TownChoice, place: TownPlace | null): string {
  if (!byNumber(c)) return "";
  return place ? `${place.town}, about ${place.people.toLocaleString("en-US")} people` : "";
}
