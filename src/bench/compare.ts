/**
 * Judging a change that may shift results (Spec 18 v1.15, BENCH-16): the same storms with several seeds, before and after. Pure
 * arithmetic on the figures `scripts/compare-kit.ts` reads off each run.
 */

/** How far a figure's mean over the seeds may move (Spec 18, "Results that may shift"). */
export interface Limit {
  /** …by this share of itself, or by this much in its own unit, whichever is more. */
  readonly share: number;
  readonly least: number;
}

export const COMPARE = {
  /** The part of a scene's storm that is compared: how long before the core reaches the town centre it starts, and how long it runs (s). */
  window: { "mixed-ef4": { lead: 25, seconds: 8 }, "ef4-town": { lead: 25, seconds: 8 }, "detail-core": { lead: 6, seconds: 10 } } as Readonly<Record<string, { lead: number; seconds: number }>>,
  /** From this many standard errors on a shift is more than chance (Student's t, 7 degrees of freedom, 1% two-sided: 8 seeds). */
  chanceT: 3.5,
  /** For a figure without one of its own. */
  limit: { share: 0.05, least: 0 } as Limit,
  /** Each about three times what chance alone moves its mean over the 8 seeds, and set before the first change was tried. Not to be loosened. */
  of: {
    "houses: mean degree of damage": { share: 0.01, least: 0.01 },
    "houses: damaged at all": { share: 0.01, least: 0 },
    "houses: roof gone or worse": { share: 0.04, least: 0 },
    "houses: destroyed": { share: 0.05, least: 1 },
    "trees down": { share: 0.01, least: 0 },
    "survey's top speed (mph)": { share: 0.06, least: 0 },
    "heavy pieces landed": { share: 0.05, least: 0 },
    "heavy pieces: middle distance (m)": { share: 0.06, least: 0 },
    "heavy pieces: far distance (m, 9 of 10 nearer)": { share: 0.125, least: 0 },
    "light pieces: middle distance (m)": { share: 0.07, least: 0 },
    "hits on buildings": { share: 0.035, least: 0 },
    "hits that broke or pierced something": { share: 0.09, least: 0 },
    "buildings hit": { share: 0.02, least: 0 },
    "peak wind at buildings, mean (mph)": { share: 0.005, least: 0 },
    "pressure inside buildings, mean (Pa)": { share: 0.01, least: 0 },
    "typed buildings: mean degree of damage": { share: 0.02, least: 0 },
    "typed buildings: damaged at all": { share: 0.01, least: 0 },
    "poles damaged": { share: 0.04, least: 0 },
    "vehicles moved": { share: 0.04, least: 0 },
    "vehicles: mean distance (m)": { share: 0.1, least: 0 },
    "detailed houses: mean degree of damage": { share: 0.07, least: 0 },
    "detailed houses: connections failed": { share: 0.125, least: 0 },
  } as Readonly<Record<string, Limit>>,
} as const;

export type Figures = Readonly<Record<string, number>>;

export interface CompareRow {
  name: string;
  before: number;
  now: number;
  /** The seeds' mean change, its standard error, and the most it may be. */
  shift: number;
  err: number;
  limit: number;
  /** `same`: chance explains it; `shifted`: more than chance, inside the limit; `too far`: beyond the limit. */
  verdict: "same" | "shifted" | "too far";
}

const mean = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(l.length, 1);

/** Per seed: the old code's run, its twin (the same storm started 1 mm aside) and the new code's. The new one is held against the mean of the old two. */
export function judge(base: readonly Figures[], twin: readonly Figures[], now: readonly Figures[]): { rows: CompareRow[]; passed: boolean } {
  const rows = Object.keys(base[0] ?? {}).map((name): CompareRow => {
    const old = base.map((f, i) => (f[name]! + twin[i]![name]!) / 2);
    const d = now.map((f, i) => f[name]! - old[i]!);
    const shift = mean(d);
    const err = Math.sqrt(d.reduce((s, x) => s + (x - shift) ** 2, 0) / Math.max(d.length - 1, 1) / Math.max(d.length, 1));
    const before = mean(old);
    const l = COMPARE.of[name] ?? COMPARE.limit;
    const limit = Math.max(l.least, l.share * Math.abs(before));
    return { name, before, now: before + shift, shift, err, limit, verdict: Math.abs(shift) > limit ? "too far" : Math.abs(shift) > COMPARE.chanceT * err ? "shifted" : "same" };
  });
  return { rows, passed: rows.every((r) => r.verdict !== "too far") };
}
