/**
 * How far something drawn has turned (Spec 06 REND-70): its rate added up over the drawn time.
 * The time times the rate now is right only while the rate stays the same: when it falls, that
 * product falls with it, and what is drawn turns back.
 */
export class Turning {
  /** rad, since the run began (or since it was first drawn) */
  angle = 0;
  private t = NaN;
  private rate = 0;

  /** The angle at time `t` (s), where it turns at `rate` (rad/s). An earlier time than the last is a new run. */
  to(t: number, rate: number): number {
    if (t < this.t) this.angle = 0;
    else if (t > this.t) this.angle += 0.5 * (this.rate + rate) * (t - this.t);
    this.t = t;
    this.rate = rate;
    return this.angle;
  }
}
