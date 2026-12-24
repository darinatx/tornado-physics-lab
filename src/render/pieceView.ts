/** Flying pieces as drawn (Spec 06 v1.45, REND-40): the sim's own, each at its place for the drawn moment. */
import type { Piece } from "../core/debris/piece";
import type { Vec3 } from "../core/math/vec";
import { DISPLAY } from "../config/render";
import { halfExtentAlong } from "../core/impact/contact";
import type { ClearWay } from "./clearWay";
import { Playback } from "./playback";

/** What the debris and building layers read of a piece. */
export type DrawnPiece = Pick<Piece, "id" | "kind" | "def" | "pos" | "q" | "resting" | "hidden" | "color" | "sourceId" | "represents" | "light">;

class Shown implements DrawnPiece {
  readonly pos: Vec3 = { x: 0, y: 0, z: 0 };
  readonly q: Piece["q"] = [0, 0, 0, 1];
  constructor(readonly piece: Piece) {}
  get id() { return this.piece.id; }
  get kind() { return this.piece.kind; }
  get def() { return this.piece.def; }
  get resting() { return this.piece.resting; }
  get hidden() { return this.piece.hidden; }
  get color() { return this.piece.color; }
  get sourceId() { return this.piece.sourceId; }
  get represents() { return this.piece.represents; }
  get light() { return this.piece.light; }
}

const UP: Vec3 = { x: 0, y: 1, z: 0 };
/** Nothing drawn here reaches farther than this from its middle (m). */
const REACH_MOST = 20;
const reachOf = (p: Piece) => Math.sqrt(p.def.dims[0] ** 2 + p.def.dims[1] ** 2 + p.def.dims[2] ** 2) / 2;
const read = (p: Piece, P: Float64Array, o: number) => {
  P[o] = p.pos.x;
  P[o + 1] = p.pos.y;
  P[o + 2] = p.pos.z;
  for (let i = 0; i < 4; i++) P[o + 3 + i] = p.q[i]!;
};

export interface PieceView {
  /** A new state of the sim, at time `t`. (`way.note` first.) */
  state(pieces: readonly Piece[], t: number): void;
  /** The pieces of the newest state, in its order, each where it is drawn at the drawn moment `t`. */
  show(t: number): readonly DrawnPiece[];
}

export function createPieceView(way: ClearWay): PieceView {
  const play = new Playback<Piece>({
    clear: (p, P, a, b) => way.clear(p.def.dims, P, a, b),
    beside: (p, P, o, t) => way.beside(reachOf(p), P, o, t),
  });
  let views = new Map<Piece, Shown>();
  const list: Shown[] = [];
  return {
    state(pieces, t) {
      play.state(t, pieces, read);
      const now = new Map<Piece, Shown>();
      list.length = pieces.length;
      pieces.forEach((p, i) => {
        const s = views.get(p) ?? new Shown(p);
        now.set(p, s);
        list[i] = s;
      });
      views = now;
    },
    show(t) {
      play.show(t);
      for (const s of list) {
        play.at(s.piece, s.pos, s.q);
        // Turning over between two states it lay in, or came down between, no corner goes into the ground.
        if (s.pos.y > REACH_MOST || s.pos.y > reachOf(s.piece)) continue;
        s.pos.y = Math.max(s.pos.y, halfExtentAlong(s as unknown as Piece, UP) - DISPLAY.still / 2);
      }
      return list;
    },
  };
}
