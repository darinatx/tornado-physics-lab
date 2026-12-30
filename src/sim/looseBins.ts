/**
 * Spec 25 — grain bins on their way: what a loose one's thin wall takes up as it rolls and is knocked about, until it folds.
 */
import { GRAVITY } from "../config/atmosphere";
import { isBin, wornBy } from "../core/blocks/round";
import type { BlockBuilding } from "../core/blocks/types";
import type { Piece } from "../core/debris/piece";

/** Each loose bin that hasn't folded, its body, where that was, its energy then (J/kg), and what its wall has taken up (J/kg). */
interface Loose {
  readonly b: BlockBuilding;
  readonly p: Piece;
  x: number;
  z: number;
  q: Piece["q"];
  energy: number;
  worn: number;
}

/** Of its speed, its height and its spin (from how it has turned in `dt` s since `was`), J/kg. */
function energyOf({ pos, vel, q, def }: Piece, was: Piece["q"], dt: number): number {
  const I = def.shape!.inertia;
  const [x, y, z, w] = was;
  const [a, b, c, d] = q;
  const turn = [w * a - x * d - y * c + z * b, w * b + x * c - y * d - z * a, w * c - x * b + y * a - z * d];
  const spin = turn.reduce((e, t, k) => e + (I[k]! * ((2 * t) / dt) ** 2) / 2, 0) / def.mass;
  return (vel.x * vel.x + vel.y * vel.y + vel.z * vel.z) / 2 + GRAVITY * pos.y + spin;
}

export class LooseBins {
  private readonly bins: Loose[] = [];

  /** One that has just gone over, and its body. */
  add(b: BlockBuilding, p: Piece | null): void {
    if (p && isBin(b)) this.bins.push({ b, p, x: p.pos.x, z: p.pos.z, q: [...p.q], energy: 0, worn: 0 });
  }

  /** `dt` s on, after its body's new place: `fold` is told of each whose wall has had enough. */
  step(dt: number, fold: (b: BlockBuilding, worn: number, p: Piece) => void): void {
    for (let i = this.bins.length - 1; i >= 0; i--) {
      const l = this.bins[i]!;
      const { b, p } = l;
      if (b.lost.wreck || p.hidden) {
        this.bins.splice(i, 1);
        continue;
      }
      if (p.resting) continue;
      const now = energyOf(p, l.q, dt);
      // (In the air nothing touches it: only the wind changes its energy.)
      if (p.pos.y < Math.hypot(b.width, b.height) / 2 + 0.5) l.worn += wornBy(Math.hypot(p.pos.x - l.x, p.pos.z - l.z), l.energy, now);
      l.x = p.pos.x;
      l.z = p.pos.z;
      l.q = [...p.q];
      l.energy = now;
      if (l.worn > b.capUnit.wreck) fold(b, l.worn, p);
    }
  }
}
