/** Vehicles, trees and broken poles that move as bodies, as drawn (Spec 06 v1.45, REND-40): by their number in their stand. */
import { POLES } from "../config/poles";
import { VEHICLES } from "../config/vehicles";
import type { Piece } from "../core/debris/piece";
import type { Vec3 } from "../core/math/vec";
import { stemProbes } from "../core/trees/debris";
import type { PoleStand } from "../sim/poles";
import type { TreeStand } from "../sim/trees";
import type { VehicleYard } from "../sim/vehicles";
import { boxOffGround } from "./clearWay";
import type { ClearWay } from "./clearWay";
import { JUMP } from "./displaySmoother";
import { Playback } from "./playback";
import type { Way } from "./playback";

/** x, y, z and the turn (x, y, z, w). */
export type Pose = readonly [number, number, number, number, number, number, number];

export interface BodyView<S> {
  /** A new state of the sim, at time `t`. (`way.note` first.) */
  state(stand: S | null, t: number): void;
  /** The drawn moment. */
  show(t: number): void;
  /** Those on their way: to be drawn anew at every draw. */
  readonly moving: ReadonlySet<number>;
  /** Where one is drawn, or null: where the sim's state has it. */
  at(i: number): Pose | null;
}

interface Kind<S> {
  count(stand: S): number;
  /** Its place and turn (new arrays whenever it moved), or null for one that isn't a body. */
  read(stand: S, i: number): { pos: readonly number[]; q: readonly number[] } | null;
  way(stand: () => S): Way<number>;
}

function createBodyView<S extends { version: number; changedSince(version: number): Iterable<number> | null }>(kind: Kind<S>): BodyView<S> {
  let stand: S | null = null;
  let version = -1;
  let last: (readonly number[] | null)[] = [];
  /** Each moving one's last state in which it moved (sim s). */
  const since = new Map<number, number>();
  let ids: number[] = [];
  const moving = new Set<number>();
  /** Those drawn where they are now, once. */
  const arrived = new Set<number>();
  const play = new Playback<number>(kind.way(() => stand!));
  const pos: Vec3 = { x: 0, y: 0, z: 0 };
  const q: Piece["q"] = [0, 0, 0, 1];
  return {
    moving,
    state(s, t) {
      const fresh = s !== stand;
      if (fresh) {
        stand = s;
        version = -1;
        last = new Array<null>(s ? kind.count(s) : 0).fill(null);
        since.clear();
        moving.clear();
        arrived.clear();
        play.clear();
      }
      if (!s) return;
      // (Those of a generated town's tiles that joined since are at rest.)
      if (!fresh) for (let i = last.length; i < kind.count(s); i++) last.push(kind.read(s, i)?.pos ?? null);
      if (s.version !== version) {
        // (Those that changed, not a whole town's.)
        const changed = fresh ? null : s.changedSince(version);
        version = s.version;
        const look = (i: number) => {
          const at = kind.read(s, i)?.pos ?? null;
          if (at === (last[i] ?? null)) return;
          // (As the town was built, or as this view first saw it: at rest.)
          if (!fresh && at) {
            since.set(i, t);
            moving.add(i);
            arrived.delete(i);
          }
          last[i] = at;
        };
        if (changed) for (const i of changed) look(i);
        else for (let i = kind.count(s) - 1; i >= 0; i--) look(i);
      }
      for (const [i, at] of since) if (t < at || t > at + JUMP || !last[i]) since.delete(i);
      ids = [...since.keys()];
      play.state(t, ids, (i, P, o) => {
        const b = kind.read(s, i)!;
        for (let k = 0; k < 3; k++) P[o + k] = b.pos[k]!;
        for (let k = 0; k < 4; k++) P[o + 3 + k] = b.q[k]!;
      });
    },
    show(t) {
      if (!moving.size) return;
      play.show(t);
      // (One that has arrived, or was cut short by a jump, is drawn there once and then left alone.)
      for (const i of moving) {
        if (!play.settled(i)) arrived.delete(i);
        else if (arrived.delete(i)) moving.delete(i);
        else arrived.add(i);
      }
    },
    at(i) {
      if (!moving.has(i) || !play.at(i, pos, q)) return null;
      return [pos.x, pos.y, pos.z, q[0], q[1], q[2], q[3]];
    },
  };
}

export function createVehicleView(way: ClearWay): BodyView<VehicleYard> {
  const dims = (y: VehicleYard, i: number): [number, number, number] => {
    const v = VEHICLES[y.specs[i]!.kind];
    return [v.length, v.width, v.height];
  };
  return createBodyView<VehicleYard>({
    count: (y) => y.specs.length,
    read: (y, i) => y.states[i]!,
    way: (y) => ({
      clear: (i, P, a, b) => way.clear(dims(y(), i), P, a, b),
      stirred: way.stirred,
      beside: (i, P, o, t) => way.beside(Math.hypot(...dims(y(), i)) / 2, P, o, t),
      offGround: (i, P, a, b, out, o) => boxOffGround(dims(y(), i), P, a, b, out, o),
    }),
  });
}

/** A long thin body's way (its foot at the pose, its length along its x axis): points along it. */
function stemWay(way: ClearWay, length: (i: number) => number): Way<number> {
  const P = new Float64Array(14);
  P[6] = P[13] = 1;
  const put = (o: number, p: Vec3) => {
    P[o] = p.x;
    P[o + 1] = p.y;
    P[o + 2] = p.z;
  };
  const probes = (S: Float64Array, o: number, L: number) => stemProbes({ x: S[o]!, y: S[o + 1]!, z: S[o + 2]! }, [S[o + 3]!, S[o + 4]!, S[o + 5]!, S[o + 6]!], L);
  return {
    clear(i, S, a, b) {
      const L = length(i);
      const [from, to] = [probes(S, a, L), probes(S, b, L)];
      return from.every((p, k) => {
        put(0, p);
        put(7, to[k]!);
        return way.clear([0, 0, 0], P, 0, 7);
      });
    },
    stirred: way.stirred,
    beside: (i, S, o, t) => way.beside(length(i), S, o, t),
  };
}

export function createTreeView(way: ClearWay): BodyView<TreeStand> {
  return createBodyView<TreeStand>({
    count: (s) => s.specs.length,
    read(s, i) {
      const b = s.states[i]!.body;
      return b ? { pos: b, q: [b[3]!, b[4]!, b[5]!, b[6]!] } : null;
    },
    way: (s) =>
      stemWay(way, (i) => {
        const st = s().states[i]!;
        return s().specs[i]!.height - (st.mode === "snapped" ? st.snapZ : 0);
      }),
  });
}

export function createPoleView(way: ClearWay): BodyView<PoleStand> {
  return createBodyView<PoleStand>({
    count: (s) => s.specs.length,
    // (One that is laid down falls by its own clock.)
    read: (s, i) => (s.states[i]!.dod >= 4 && !s.states[i]!.laid ? s.states[i]! : null),
    way: () => stemWay(way, () => POLES.height),
  });
}
