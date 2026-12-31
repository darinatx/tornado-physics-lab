/**
 * A medium city's downtown by the blocks of its old grid (Spec 24, Slice F): an outline of the city's own, and round it the old blocks that go on, looser. From the
 * plan alone, so that the map, the high-rises and the tiles have the same one.
 */
import { DOWNTOWN as D, TILE, TOWN_STREETS as T, USE } from "../../config/towns";
import { draws, FOR } from "./draws";
import { TYPE_NO } from "./highways";
import type { TownPlan } from "./plan";

/** One block with shops and offices: so many blocks east and south of the city's middle, whether it is downtown, and how far out it counts (0: the middle, 1: downtown's edge, up to 2 round it). */
export interface OldBlock {
  u: number;
  v: number;
  core: boolean;
  out: number;
}
export interface Downtown {
  /** A block's size along x and along z, middle of street to middle of street, and the city's middle (m, the plan's coordinates). */
  bw: number;
  bd: number;
  mid: { x: number; z: number };
  blocks: readonly OldBlock[];
  /** The one a place is in; undefined where houses or apartments stand. */
  at(x: number, z: number): OldBlock | undefined;
  /** How many blocks a place in a neighborhood is from the nearest of them, up to 3: there small shops stand among the houses. 0: anywhere else. */
  belt(x: number, z: number): number;
}

const known = new WeakMap<TownPlan, Downtown | null>();
/** Null but in medium cities. (Metros' come with slice G.) */
export function downtownOf(p: TownPlan): Downtown | null {
  let d = known.get(p);
  if (d === undefined) known.set(p, (d = p.type === "medium" ? made(p) : null));
  return d;
}

function made(p: TownPlan): Downtown {
  const r = draws(p.number, FOR.downtown, TYPE_NO[p.type]);
  const mid = p.centers.find((o) => o.main)!;
  // An old grid's blocks: the long way north and south where its long streets run east and west.
  const [bw, bd] = p.number % 2 === 1 ? [T.blockLong, T.blockShort] : [T.blockShort, T.blockLong];
  // The four tiles round the middle, all of the oldest age.
  const [nu, nv] = [Math.round(TILE / bw), Math.round(TILE / bd)];
  const key = (u: number, v: number) => (v + nv) * 2 * nu + u + nu;
  const useAt = (x: number, z: number) => p.use[Math.floor((z - p.z0) / p.c) * p.n + Math.floor((x - p.x0) / p.c)]!;

  const size = r.int(D.blocks[0], D.blocks[1]);
  const waves = [2, 3].map((k) => ({ k, a: r.in(D.waves[0], D.waves[1]), h: r.in(0, 2 * Math.PI) }));
  // Its main roads out of the middle: east, south, west, north.
  const N = p.n / p.q;
  const [I, J] = [Math.round((mid.x - p.x0) / TILE), Math.round((mid.z - p.z0) / TILE)];
  const pull = ([[0, I, J], [1, I, J], [0, I - 1, J], [1, I, J - 1]] as const).map(([way, i, j]) => {
    const near = r.in(D.road[0], D.road[1]);
    return p.roads[way][j * (N + 1) + i] ? near : 1;
  });

  const free: { u: number; v: number; far: number; use: number }[] = [];
  for (let v = -nv; v < nv; v++)
    for (let u = -nu; u < nu; u++) {
      const own = r.in(1 - D.uneven, 1 + D.uneven);
      const [x, z] = [(u + 0.5) * bw, (v + 0.5) * bd];
      const use = useAt(mid.x + x, mid.z + z);
      if (use !== USE.downtown && use !== USE.main && use !== USE.flats && use !== USE.homes && use !== USE.roomy) continue;
      const h = Math.atan2(z, x);
      const along = Math.min(v === 0 || v === -1 ? pull[u < 0 ? 2 : 0]! : 1, u === 0 || u === -1 ? pull[v < 0 ? 3 : 1]! : 1);
      free.push({ u, v, use, far: Math.hypot(x, z) * own * along * waves.reduce((m, w) => m + w.a * Math.cos(w.k * h + w.h), 1) });
    }
  const all = new Map(free.map((b) => [key(b.u, b.v), b]));
  const beside = ({ u, v }: { u: number; v: number }) => ([[u - 1, v], [u + 1, v], [u, v - 1], [u, v + 1]] as const).flatMap(([a, b]) => (a < -nu || a >= nu || b < -nv || b >= nv ? [] : (all.get(key(a, b)) ?? [])));

  // From the four round the middle on, always the nearest beside it.
  const core = new Set(free.filter((b) => (b.u === 0 || b.u === -1) && (b.v === 0 || b.v === -1)));
  const next = new Set([...core].flatMap(beside).filter((b) => !core.has(b)));
  while (core.size < size && next.size) {
    const b = [...next].reduce((a, o) => (o.far < a.far ? o : a));
    next.delete(b);
    core.add(b);
    for (const o of beside(b)) if (!core.has(o)) next.add(o);
  }
  // No holes, no block that hangs on by one side alone.
  const sides = (b: { u: number; v: number }) => beside(b).filter((o) => core.has(o)).length;
  for (const b of free) if (!core.has(b) && sides(b) >= 3) core.add(b);
  for (const b of [...core].sort((a, o) => o.far - a.far)) if (sides(b) < 2) core.delete(b);

  const edge = Math.max(...[...core].map((b) => b.far));
  const out = (b: { far: number }) => Math.min(2, Math.max(1, b.far / edge));
  const blocks = free
    .filter((b) => {
      const v = r();
      // (Never one by itself among houses: the user, 2026-12-30.)
      return core.has(b) || ((b.use === USE.downtown || b.use === USE.main) && sides(b) > 0 && v < D.round);
    })
    .map((b): OldBlock => ({ u: b.u, v: b.v, core: core.has(b), out: core.has(b) ? b.far / edge : out(b) }));
  const byKey = new Map(blocks.map((b) => [key(b.u, b.v), b]));
  const belt = new Map<number, number>();
  for (const b of free) {
    if (byKey.has(key(b.u, b.v)) || b.use === USE.flats) continue;
    const far = Math.min(...blocks.map((o) => Math.max(Math.abs(o.u - b.u), Math.abs(o.v - b.v))));
    if (far <= D.belt.share.length) belt.set(key(b.u, b.v), far);
  }
  const keyAt = (x: number, z: number): number => {
    const [u, v] = [Math.floor((x - mid.x) / bw), Math.floor((z - mid.z) / bd)];
    return u < -nu || u >= nu || v < -nv || v >= nv ? -1 : key(u, v);
  };
  return {
    bw,
    bd,
    mid: { x: mid.x, z: mid.z },
    blocks,
    at: (x, z) => byKey.get(keyAt(x, z)),
    belt: (x, z) => belt.get(keyAt(x, z)) ?? 0,
  };
}
