/**
 * Render quality tiers (Spec 21 v1.3, MOB-08 to MOB-12). Pure: the frame test, the governor
 * and the dust's draw scaling. Tiers change only how the picture is drawn; nothing in
 * src/core or src/sim reads them.
 */
import { QUALITY, QUALITY_TIERS } from "../config/render";

export type TierName = keyof typeof QUALITY_TIERS;
/** Highest first. */
export const TIER_ORDER: readonly TierName[] = ["high", "medium", "low"];
export type QualitySettings = (typeof QUALITY_TIERS)[TierName];

export function median(xs: readonly number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** The frame test (MOB-10): the highest tier whose estimated frame (High's median frame × the
 *  tier's cost share) fits the target; the lowest if none does. */
export function pickTier(highFramesMs: readonly number[], targetMs: number): TierName {
  const m = median(highFramesMs);
  for (const t of TIER_ORDER) if (m * QUALITY_TIERS[t].costShare <= targetMs) return t;
  return TIER_ORDER[TIER_ORDER.length - 1]!;
}

/**
 * The governor (MOB-09): one tier down after `downWindow` s of median frames over target ×
 * `downOver`, one up after `upWindow` s under target × `upUnder`, at most one change per
 * `minBetween` s. After a change its windows start again, so each decision sees only frames
 * drawn at the tier in use.
 */
export class Governor {
  tier: TierName;
  private samples: { t: number; ms: number }[] = [];
  private since: number | null = null;
  private lastChange: number;

  constructor(
    private readonly targetMs: number,
    tier: TierName,
    startedAt = -Infinity,
  ) {
    this.tier = tier;
    this.lastChange = startedAt;
  }

  /** A frame of `ms` ending at time `t` (s). Returns the new tier when it changes. */
  sample(t: number, ms: number): TierName | null {
    if (this.since === null) this.since = t;
    this.samples.push({ t, ms });
    while (this.samples.length && this.samples[0]!.t < t - QUALITY.upWindow) this.samples.shift();
    if (t - this.lastChange < QUALITY.minBetween) return null;
    const covered = t - this.since;
    const i = TIER_ORDER.indexOf(this.tier);
    if (covered >= QUALITY.downWindow && i < TIER_ORDER.length - 1) {
      const recent = this.samples.filter((s) => s.t > t - QUALITY.downWindow).map((s) => s.ms);
      if (median(recent) > this.targetMs * QUALITY.downOver) return this.change(TIER_ORDER[i + 1]!, t);
    }
    if (covered >= QUALITY.upWindow && i > 0) {
      if (median(this.samples.map((s) => s.ms)) < this.targetMs * QUALITY.upUnder) return this.change(TIER_ORDER[i - 1]!, t);
    }
    return null;
  }

  private change(to: TierName, t: number): TierName {
    this.tier = to;
    this.lastChange = t;
    this.samples = [];
    this.since = null;
    return to;
  }
}

/**
 * Quality: Auto or a fixed tier (MOB-09, MOB-10). With a mouse Auto is High and nothing
 * changes it (Spec 21 decision 15); on touch, Auto runs the frame test and then the governor.
 * A manual pick turns both off.
 */
export class QualityController {
  mode: "auto" | TierName = "auto";
  tier: TierName = "high";
  testing: boolean;
  readonly targetMs: number;
  private readonly coarse: boolean;
  private gov: Governor;
  private testStart: number | null = null;
  private testFrames: number[] = [];

  constructor(o: { coarse: boolean }) {
    this.coarse = o.coarse;
    this.targetMs = 1000 / (o.coarse ? QUALITY.targetFpsTouch : QUALITY.targetFpsFine);
    this.testing = o.coarse;
    this.gov = new Governor(this.targetMs, "high");
  }

  /** A frame of `ms` ending at time `t` (s). Returns the new tier when it changes. */
  sample(t: number, ms: number): TierName | null {
    if (this.mode !== "auto" || !this.coarse) return null;
    if (this.testing) {
      if (this.testStart === null) this.testStart = t;
      const e = t - this.testStart;
      if (e >= QUALITY.testSettle) this.testFrames.push(ms);
      if (e < QUALITY.testSettle + QUALITY.testLength) return null;
      this.testing = false;
      const pick = pickTier(this.testFrames, this.targetMs);
      this.gov = new Governor(this.targetMs, pick, t);
      return this.set_(pick);
    }
    const c = this.gov.sample(t, ms);
    return c ? this.set_(c) : null;
  }

  /** The user's pick from the Quality menu. */
  set(m: "auto" | TierName): void {
    this.mode = m;
    if (m !== "auto") this.tier = m;
    else if (!this.coarse) this.tier = "high";
    else if (!this.testing) this.gov = new Governor(this.targetMs, this.tier);
  }

  private set_(t: TierName): TierName | null {
    if (t === this.tier) return null;
    this.tier = t;
    return t;
  }
}

/**
 * Dust drawn at a tier's cap (MOB-12): `want` tracers at High become at most `cap`, and each drawn
 * one stands for more: its opacity scales up to 1, then its size, so count × opacity × area stays
 * High's and the curtain reads the same density.
 */
export function dustDraw(want: number, cap: number, base: { opacity: number; size: number }): { count: number; opacity: number; size: number } {
  const count = Math.min(want, cap);
  if (count <= 0 || count === want) return { count, opacity: base.opacity, size: base.size };
  const k = want / count;
  const opacity = Math.min(1, base.opacity * k);
  return { count, opacity, size: base.size * Math.sqrt((base.opacity * k) / opacity) };
}
