/**
 * Is the debris down? (Spec 16 v1.21, REP-28.) After the tornado the app's run goes on until, for a few seconds,
 * nothing has been in the air above the town, no loose piece or vehicle has got anywhere, and no damage has changed.
 * Judged by the distance something has got, not by whether it is at rest: some heavy pieces twitch in place for good.
 * It only reads the sim. The app's run asks it (simServices.ts, `untilSettled`); the sim itself never stops for it.
 */
import { REPORT } from "../config/report";
import type { Piece } from "../core/debris/piece";
import type { Sim } from "./loop";

/** Where something was when it last counted as moved, and when that was (s, sim time). */
interface Spot {
  x: number;
  y: number;
  z: number;
  t: number;
}

export class SettleWatch {
  /** Pieces, vehicles and bundles of paper on the move at the last look. */
  moving = 0;
  private readonly spots = new Map<number, Spot>();
  private nextLook = -Infinity;
  /** When something last moved or was in the air above the town, or damage last changed. */
  private lastChange = -Infinity;
  private damage: number | null = null;
  private down = false;

  reset(): void {
    this.moving = 0;
    this.spots.clear();
    this.nextLook = this.lastChange = -Infinity;
    this.damage = null;
    this.down = false;
  }

  /** Whether the run can end now. Call it as often as you like: it looks once a second of sim time. */
  look(sim: Sim): boolean {
    const s = sim.snapshot;
    if (s.phase !== "dissipated") {
      this.reset();
      return false;
    }
    const { every, quiet, longest } = REPORT.settle;
    const t = s.time;
    if (t >= this.nextLook) {
      this.nextLook = t + every;
      const air = s.debris.aloft + s.debris.light;
      if (air > 0 || (this.damage !== null && this.damage !== s.damageVersion)) this.lastChange = t;
      this.damage = s.damageVersion;
      let loose = 0;
      for (const p of sim.debris.pieces) if (!p.hidden && this.moved(p.id, p.pos.x, p.pos.y, p.pos.z, p.resting, t)) loose++;
      sim.world.vehicles?.states.forEach((v, i) => {
        // (One the wind never moved has no time; keys below the pieces', which count from 0.)
        if (v.time !== Infinity && this.moved(-1 - i, v.pos[0], v.pos[1], v.pos[2], !v.moving, t)) loose++;
      });
      this.moving = air + loose;
      this.down = this.moving === 0 && t - this.lastChange >= quiet;
    }
    const since = t - s.lifetime;
    return since > longest || (since > REPORT.endDelay && this.down);
  }

  /** The loose pieces that never came to rest but have got nowhere either, and since when (s). */
  lying(sim: Sim): { piece: Piece; since: number }[] {
    const t = sim.snapshot.time;
    const out: { piece: Piece; since: number }[] = [];
    for (const piece of sim.debris.pieces) {
      const s = this.spots.get(piece.id);
      if (s && !piece.resting && !piece.hidden && t - s.t >= REPORT.settle.quiet) out.push({ piece, since: s.t });
    }
    return out;
  }

  /** Has it got anywhere in the last few seconds? What rests now and then keeps its spot. */
  private moved(key: number, x: number, y: number, z: number, resting: boolean, t: number): boolean {
    const s = this.spots.get(key);
    if (!s) {
      if (resting) return false;
      this.spots.set(key, { x, y, z, t });
      this.lastChange = t;
      return true;
    }
    if (Math.hypot(x - s.x, y - s.y, z - s.z) > REPORT.settle.moved) {
      Object.assign(s, { x, y, z, t });
      this.lastChange = t;
    }
    return !resting && t - s.t < REPORT.settle.quiet;
  }
}
