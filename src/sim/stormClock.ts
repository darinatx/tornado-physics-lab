/**
 * Spec 11 / Spec 08: the storm clock. In the full life cycle it runs time-lapse (storm minutes per
 * real second) until the tornado stage, spawns the sim's tornado there, then follows the sim's own
 * time 1:1 while the tornado runs (so the damage physics, on the sim's fixed timestep, is
 * unchanged), and resumes the time-lapse after it. As the mature storm it follows the sim's
 * tornado. Moved from the storm POC (simStorm.ts `lcStep`, `lcSeek`) unchanged; real time is
 * passed in instead of read from the page's clock.
 */
import { growthSimple, LCS, type SimpleGrowth } from "../core/storm/lifecycle";
import { tornadoStage } from "../core/storm/structure";

export type TornadoPhase = "none" | "running" | "done";

/** The sim tornado's lifetime (s) assumed before the sim reports one. */
const DEFAULT_TORNADO_S = 370;
/** Longest real-time step the time-lapse takes in one frame (s): a stalled frame doesn't jump. */
const MAX_REAL_DT = 0.1;
/** How fast the clouds move outside the tornado stage (× real time). */
const CLOUD_TIMELAPSE = 6;

export class StormClock {
  /** Full life cycle (true) or the mature storm (false). */
  on = false;
  playing = true;
  /** Storm seconds per real second while the time-lapse runs. */
  speed = 60;
  /** Storm clock, minutes. */
  min: number = LCS.start;
  phase: TornadoPhase = "none";
  /** Cloud animation time (s): the sim's time during the tornado, a time-lapse otherwise. */
  animT = 0;
  /** Spec 11 v2.13 (STORM-35): how fast the clouds of the mature storm move while it waits for a tornado (sim seconds a second:
   *  the sim's chosen speed, 0 paused). */
  idleRate = 0;
  /** How long it has waited so (s). */
  private idleT = 0;
  /** Storm seconds this frame (the parcel clouds move by it). */
  stormDt = 0;
  /** The sim tornado's lifetime (s), last seen. */
  lastTornadoS = DEFAULT_TORNADO_S;
  private torT0 = 0;
  private lastSimT = 0;

  /**
   * One frame. `simTime`, `lifetime`: the sim's clock and its tornado's lifetime (s); `realDt`:
   * real seconds since the last frame; `spawn`: start the sim's tornado; `simLife`: the storm's
   * `life` from the sim (Spec 11 v2.0, the storm steering the tornado), which the tornado stage
   * then follows (absent: the v1.x mapping of the tornado's time).
   */
  step(simTime: number, lifetime: number, realDt: number, spawn: () => void, simLife?: number): SimpleGrowth {
    const dtR = Math.min(MAX_REAL_DT, Math.max(0, realDt));
    const torSec = lifetime > 0 ? lifetime : DEFAULT_TORNADO_S;
    this.lastTornadoS = torSec;
    if (!this.on) {
      // the mature storm: its tornado stage follows the sim's tornado
      const p = lifetime > 0 ? Math.min(1, Math.max(0, simTime / lifetime)) : 0;
      if (simTime < this.lastSimT) this.idleT = 0; // a new run looks the same each time
      const idle = simTime === 0 ? dtR * this.idleRate : 0;
      this.idleT += idle;
      this.animT = this.idleT + simTime;
      this.stormDt = Math.min(1, Math.max(0, simTime - this.lastSimT) + idle);
      this.lastSimT = simTime;
      return { ...growthSimple(LCS.torStart + (p * torSec) / 60, torSec / 60, simLife ?? 0.22 + 0.68 * p), stage: "" };
    }
    const min0 = this.min;
    let torLife: number | null = null;
    if (this.phase === "running") {
      this.torT0 = Math.min(this.torT0, simTime); // the sim's clock restarts with the tornado
      const rel = simTime - this.torT0;
      if (rel >= torSec) {
        this.phase = "done";
        this.min = LCS.torStart + torSec / 60;
      } else {
        this.min = LCS.torStart + rel / 60;
        torLife = simLife ?? 0.22 + 0.68 * (rel / torSec);
        this.animT += Math.max(0, simTime - this.lastSimT);
      }
    } else if (this.playing) {
      const next = this.min + (dtR * this.speed) / 60;
      if (this.min < LCS.torStart && next >= LCS.torStart && this.phase === "none") {
        this.min = LCS.torStart;
        spawn();
        this.phase = "running";
        this.torT0 = simTime;
      } else this.min = Math.min(LCS.end, next);
      if (this.min >= LCS.end) this.playing = false;
      this.animT += dtR * CLOUD_TIMELAPSE;
    }
    this.lastSimT = simTime;
    this.stormDt = Math.max(0, (this.min - min0) * 60);
    const g = growthSimple(this.min, torSec / 60, torLife);
    // Spec 07 v1.22: while the storm's tornado runs, the headline names its stage from the storm
    if (torLife !== null && simLife !== undefined) g.stage = `Tornado: ${tornadoStage(simLife).toLowerCase()}`;
    return g;
  }

  /** Scrub to `min`. Into the tornado stage, the sim's tornado starts there (its own clock from 0),
   *  so the funnel comes down out of the wall cloud. */
  seek(min: number, spawn: () => void): void {
    this.min = min;
    this.phase = min < LCS.torStart ? "none" : "done";
    if (min >= LCS.torStart && min < LCS.torStart + this.lastTornadoS / 60) {
      this.min = LCS.torStart;
      spawn();
      this.phase = "running";
      this.torT0 = Infinity; // taken from the sim's restarted clock on the next frame
    }
  }
}
