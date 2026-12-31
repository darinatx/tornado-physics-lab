/** A mobile home park (Spec 24, Slice D): one way in from its main road, lanes that all go on to others, homes with their ends to them, and beside each a place for its
 *  car. X along the road, Z back from it. */
import { LOTS } from "../../config/towns";
import type { Draws } from "./draws";
import { Draft, FACE } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

const L = LOTS;
const P = LOTS.park;
/** Half the width of the step before a home's door. */
const H = 0.7;
/** From a lane's edge to the far end of the longest home and a step behind it. */
const ROW = P.setback + P.long + P.behind;

/** `clear`: how far the lanes keep from its front line, its left and its right edge (m), for the main roads there. `deep`: no deeper than this. */
export function parkSite(r: Draws, p: Place, w: number, d: number, clear: readonly [number, number, number] = [31, 0, 0], deep: number = P.deep): Site {
  const [z0, z1] = [Math.max(clear[0], L.side + ROW), 0];
  // As many lanes back from the road as fit, homes on both sides of each; where there is no room for the last homes, only its lane.
  const both = 2 * ROW + P.lane;
  /** With the first lane (−1), the last (1) or none (0) right at the edge: from where to where, and how many lanes. */
  const fit = (bare: -1 | 0 | 1) => {
    const x0 = -w / 2 + Math.max(L.side, clear[1] - (bare < 0 ? 0 : ROW));
    const x1 = w / 2 - Math.max(L.side, clear[2] - (bare > 0 ? 0 : ROW));
    return { bare, x0, x1, lanes: Math.floor((x1 - x0 + (bare ? ROW : 0)) / both + 1e-9) };
  };
  const [one, two] = r.is(0.5) ? ([-1, 1] as const) : ([1, -1] as const);
  const { bare, x0, x1, lanes } = [fit(0), fit(one), fit(two)].reduce((a, b) => (b.lanes > a.lanes ? b : a));
  const [cut, on] = [bare !== 0, bare < 0];
  const from = x0 + (x1 - x0 - (lanes * both - (cut ? ROW : 0))) * r.in(0.3, 0.7);
  /** The near edge of each lane. */
  const at = Array.from({ length: lanes }, (_, k) => from + (cut && on ? 0 : ROW) + k * both);
  const [left, right] = [at[0]!, at[lanes - 1]! + P.lane];
  const homes = Math.floor((Math.min(d, deep) - z0 - 2 * P.lane - L.side - 2) / P.space);
  const back = z0 + P.lane + 2 + homes * P.space;
  const s = new Draft(r, w, back + P.lane + L.side + z1, 12);
  s.fill("asphalt", left, z0, right, z0 + P.lane);
  s.fill("asphalt", left, back, right, back + P.lane);
  for (const x of at) s.fill("asphalt", x, z0 + P.lane, x + P.lane, back);
  // The way in, not always in the middle.
  const gate = lanes === 1 ? at[0]! + P.lane / 2 : (left + right) / 2 + r.in(-0.3, 0.3) * (right - left);
  s.fill("asphalt", gate - L.wayHalf, L.lawn, gate + L.wayHalf, z0);
  let id = p.id;
  // (Most homes have their car on the same side: a park is laid out in a day.)
  const usual = r.is(0.5);
  /** A home on its ground, `u` m along the lane from where that begins: its end `P.setback` from the lane's edge at `edge`, on the side `out` of it. */
  const home = (alongX: boolean, edge: number, out: 1 | -1, u: number) => {
    if (r.is(P.empty)) return;
    const kind = r.is(P.double) ? "doubleWide" : "singleWide";
    const turn = alongX ? (out < 0 ? FACE.right : FACE.left) : out < 0 ? FACE.back : FACE.road;
    const b = s.stand(kind, id++, 0, 0, turn, {});
    const flip = r.is(0.15) !== usual;
    // Its own width first, then its car's place, or the other way round.
    const wall = flip ? P.space - 1 - b.depth / 2 : 1 + b.depth / 2;
    const mid = edge + out * (P.setback + b.width / 2);
    Object.assign(b, alongX ? { x: u + wall, z: mid } : { x: mid, z: u + wall });
    const side = flip ? -1 : 1;
    // (Close beside its wall, so that steps lead right down to it.)
    const c = u + wall + side * (b.depth / 2 + P.beside + P.car);
    const strip = (lo: number, hi: number, v0: number, v1: number, walk: boolean) => {
      const [n, f] = [Math.min(edge + out * lo, edge + out * hi), Math.max(edge + out * lo, edge + out * hi)];
      const [q0, q1] = [Math.min(v0, v1), Math.max(v0, v1)];
      const more = walk ? { walk: true as const } : { car: P.taken };
      if (alongX) s.fill("concrete", q0, n, q1, f, more);
      else s.fill("concrete", n, q0, f, q1, more);
    };
    strip(0, P.carLong, c - P.car, c + P.car, false);
    // Its door in the long wall by the car, and the step between the two.
    const edgeOf = u + wall + (side * b.depth) / 2;
    const near = edge + out * (P.setback + 3.2);
    const lim: readonly [number, number] = [Math.min(edge + out * (P.setback + 1), edge + out * (P.carLong - H)), Math.max(edge + out * (P.setback + 1), edge + out * (P.carLong - H))];
    const door = alongX ? s.door(edgeOf, near, false, lim) : s.door(near, edgeOf, false, lim);
    const o = Math.abs((alongX ? door.z : door.x) - edge);
    strip(o - H, o + H, edgeOf, c - side * P.car, true);
  };
  for (const [k, x] of at.entries()) {
    for (let n = 0; n < homes; n++) {
      const u = z0 + P.lane + 1 + n * P.space;
      if (!(cut && on && k === 0)) home(false, x, -1, u);
      if (!(cut && !on && k === lanes - 1)) home(false, x + P.lane, 1, u);
    }
  }
  // And along the first lane, their backs to the road, on both sides of the way in.
  for (const [a, b] of [[Math.max(-w / 2 + L.side, left - 6), gate - L.wayHalf - 3], [gate + L.wayHalf + 3, Math.min(w / 2 - L.side, right + 6)]] as const) {
    const n = Math.floor((b - a) / P.space);
    for (let e = 0; e < n; e++) home(true, z0, -1, (a + b - n * P.space) / 2 + e * P.space);
  }
  s.way(gate);
  s.green();
  // (Never the other way round: its two sides may lie by different roads.)
  return s.at("park", p, false, id - p.id, 0);
}
