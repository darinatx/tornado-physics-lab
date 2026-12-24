/** Flying pieces as drawn (Spec 06 v1.45, REND-40): the sim's own, each at its place for the drawn moment. */
import type { Piece } from "../core/debris/piece";
import type { Vec3 } from "../core/math/vec";
import { boxOffGround } from "./clearWay";
import type { ClearWay } from "./clearWay";
import { Playback } from "./playback";

/** What the debris and building layers read of a piece. */
export type DrawnPiece = Pick<Piece, "id" | "kind" | "def" | "pos" | "q" | "resting" | "hidden" | "color" | "sourceId" | "represents" | "light"> & {
  /** Another number, never used before, whenever it is drawn somewhere else (undefined: not known). */
  readonly moves?: number;
};

let steps = 0;
class Shown implements DrawnPiece {
  readonly pos: Vec3 = { x: 0, y: 0, z: 0 };
  readonly q: Piece["q"] = [0, 0, 0, 1];
  moves = 0;
  private drawnAt = -1;
  constructor(readonly piece: Piece) {}
  /** Is it drawn elsewhere than at the last draw? (`moved`: Playback's.) */
  stale(moved: number): boolean {
    if (moved === this.drawnAt) return false;
    this.drawnAt = moved;
    this.moves = ++steps;
    return true;
  }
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
    stirred: way.stirred,
    beside: (p, P, o, t) => way.beside(reachOf(p), P, o, t),
    offGround: (p, P, a, b, out, o) => boxOffGround(p.def.dims, P, a, b, out, o),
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
        if (!s.stale(play.moved(s.piece))) continue;
        play.at(s.piece, s.pos, s.q);
      }
      return list;
    },
  };
}
