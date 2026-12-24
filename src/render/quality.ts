/**
 * Render quality tiers (Spec 21 v1.3, MOB-08 to MOB-12, MOB-20). Pure: the frame test, the governors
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
 * Auto with a mouse (Spec 21 v1.10, MOB-20): from High one tier down when the graphics card can't keep up, and never for a slow
 * processor. It can't see from the frames whether there is room for more, so it goes up only when asked to try (`tryHigher`).
 */
export class MouseGovernor {
  tier: TierName = "high";
  private frames: { t: number; ms: number; counts: boolean }[] = [];
  /** Frames count from here on (s). */
  private from: number | null = null;
  private last = -Infinity;
  private look = 0;
  private lastChange = -Infinity;
  private lastDown = -Infinity;
  /** The average frame in the last second before a step down, until its gain is judged. */
  private before: number | null = null;
  /** A step down gained nothing at this average frame: none until the next try, or until frames are slower still. */
  private held: number | null = null;
  private asked = false;
  private trying = false;

  constructor(private readonly targetMs: number) {}

  /** A new storm or another window: try one tier higher when it's time. */
  tryHigher(): void {
    this.asked = true;
  }

  /** A frame of `ms` ending at time `t` (s), `main` ms of which the main thread was busy. Returns the new tier when it changes. */
  sample(t: number, ms: number, main: number): TierName | null {
    const M = QUALITY.mouse;
    // (nothing was drawn for a while: what was measured before it is over)
    if (this.from === null || t - this.last > QUALITY.downWindow) this.restart(t);
    this.last = t;
    if (this.asked && t - this.lastChange >= QUALITY.minBetween) {
      this.asked = false;
      this.held = this.before = null;
      if (this.tier !== "high") {
        this.trying = true;
        return this.change(-1, t);
      }
    }
    if (t < this.from!) return null;
    // (late for the main thread's work alone, which ends less than a refresh before the next frame: late at any tier)
    this.frames.push({ t, ms, counts: main <= this.targetMs || ms > main + this.targetMs });
    if (t < this.look) return null;
    this.look = t + M.every;
    this.frames = this.frames.filter((f) => f.t > t - QUALITY.downWindow);
    if (t - this.from! < QUALITY.downWindow) return null;
    const own = this.frames.filter((f) => f.counts);
    if (own.length < M.counted * this.frames.length) return null;
    const most = M.hitch * median(own.map((f) => f.ms));
    const average = (of: typeof own) => of.reduce((s, f) => s + Math.min(f.ms, most), 0) / of.length;
    const mean = average(own);
    if (this.before !== null) {
      const gained = mean < M.gain * this.before;
      this.before = null;
      if (!gained) {
        this.held = mean;
        return this.change(-1, t);
      }
    }
    const slow = mean > this.targetMs * QUALITY.downOver;
    if (!slow) this.trying = false;
    if (this.held !== null && mean > QUALITY.downOver * this.held) this.held = null;
    if (!slow || this.held !== null || this.tier === "low" || (!this.trying && t - this.lastDown < QUALITY.minBetween)) return null;
    this.trying = false;
    // (the window may reach back to before the picture turned slow)
    const latest = own.filter((f) => f.t > t - M.latest);
    this.before = latest.length ? average(latest) : mean;
    this.lastDown = t;
    return this.change(1, t);
  }

  private restart(from: number): void {
    this.from = from;
    this.frames = [];
  }

  private change(by: 1 | -1, t: number): TierName {
    this.tier = TIER_ORDER[TIER_ORDER.indexOf(this.tier) + by]!;
    this.lastChange = t;
    this.restart(t + QUALITY.mouse.settle);
    return this.tier;
  }
}

/**
 * Quality: Auto or a fixed tier (MOB-09, MOB-10, MOB-20). On touch, Auto runs the frame test and then the
 * governor; with a mouse it starts at High and has a governor of its own. A manual pick turns them off.
 */
export class QualityController {
  mode: "auto" | TierName = "auto";
  tier: TierName = "high";
  testing: boolean;
  readonly targetMs: number;
  private readonly coarse: boolean;
  private gov: Governor;
  private mouse: MouseGovernor;
  private testStart: number | null = null;
  private testFrames: number[] = [];

  constructor(o: { coarse: boolean }) {
    this.coarse = o.coarse;
    this.targetMs = 1000 / (o.coarse ? QUALITY.targetFpsTouch : QUALITY.targetFpsFine);
    this.testing = o.coarse;
    this.gov = new Governor(this.targetMs, "high");
    this.mouse = new MouseGovernor(this.targetMs);
  }

  /** A new storm, or the window has another size: with a mouse, Auto tries one tier higher (MOB-20). */
  tryHigher(): void {
    this.mouse.tryHigher();
  }

  /** A frame of `ms` ending at time `t` (s), the main thread busy for `main` ms of it. Returns the new tier when it changes. */
  sample(t: number, ms: number, main = 0): TierName | null {
    if (this.mode !== "auto") return null;
    if (!this.coarse) {
      const c = this.mouse.sample(t, ms, main);
      return c ? this.set_(c) : null;
    }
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
    else if (!this.coarse) {
      this.mouse = new MouseGovernor(this.targetMs);
      this.tier = "high";
    }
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
