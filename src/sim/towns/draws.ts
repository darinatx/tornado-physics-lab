/** Random streams of a generated town (Spec 24): one for each step, tile and edge, from the town's own number, so that none depends on what was made before. */
import { createRng } from "../rng";

export interface Draws {
  (): number;
  /** Between a and b. */
  in(a: number, b: number): number;
  is(p: number): boolean;
  /** A whole number from a to b. */
  int(a: number, b: number): number;
  of<T>(list: readonly T[]): T;
}

/** A 32-bit hash of whole numbers (murmur3's mixing). */
export function mix(...keys: readonly number[]): number {
  let h = 0x9747b28c;
  for (const key of keys) {
    let k = Math.imul(key | 0, 0xcc9e2d51);
    k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
    h ^= k;
    h = (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0;
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** What a stream is for. */
export const FOR = { edge: 1, tile: 2, lots: 3, house: 4, trees: 5, poles: 6, cars: 7, survey: 8, roads: 9, growth: 10, use: 11, names: 12, skyline: 13, hoods: 14, sites: 15, land: 16, downtown: 17 } as const;

export function draws(...keys: readonly number[]): Draws {
  const rng = createRng(mix(...keys));
  return Object.assign(() => rng(), {
    in: (a: number, b: number) => a + (b - a) * rng(),
    is: (p: number) => rng() < p,
    int: (a: number, b: number) => a + Math.floor(rng() * (b - a + 1)),
    of: <T>(l: readonly T[]) => l[Math.floor(rng() * l.length)]!,
  });
}
