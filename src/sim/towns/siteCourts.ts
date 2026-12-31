/** Apartments with their parking (Spec 24, Slice D): 1.5 stalls a home, none farther than 60 m from its building. X along the road, Z back from it. */
import { LOTS } from "../../config/towns";
import type { Draws } from "./draws";
import { AISLE, DEEP, Draft, FACE, MODULE, STALL } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

const L = LOTS;
const F = L.flats;
const H = L.pathHalf;

/** Where a building may stand: its middle, the way its front looks, the longest it can be, and how far the walk before its front is. */
interface Slot {
  x: number;
  z: number;
  turn: number;
  width: number;
  walk: number;
  /** From where to where that walk goes, along the front. */
  span: readonly [number, number];
  /** Where its doors are, along the front. */
  doors?: number[];
}
type At = (u: number) => { x: number; z: number; turn: number };

/** As many buildings of about the usual length as stand in a line, their lengths a little different. */
function line(r: Draws, from: number, to: number, walk: number, span: readonly [number, number], at: At): Slot[] {
  const n = Math.max(1, Math.round((to - from + F.gap) / (F.width + F.gap)));
  const room = to - from - (n - 1) * F.gap;
  if (room / n < F.least) return [];
  const share = Array.from({ length: n }, () => 1 + r.in(-F.vary, F.vary));
  const all = share.reduce((t, v) => t + v, 0);
  let u = from;
  return share.map((v) => {
    const width = (room * v) / all;
    const q = { ...at(u + width / 2), width, walk, span };
    u += width + F.gap;
    return q;
  });
}
const lengthOf = (l: readonly Slot[]) => l.reduce((t, q) => t + q.width, 0);
/** The floor that so many stalls are for. */
const floorFor = (stalls: number) => (stalls / L.rate.flat) * L.homeFloor;

/** Buildings in these places with as much floor as there are stalls for, in two stories or three, else shorter ones; and from the walk before each a path to
 *  its doors. How many homes. */
function build(s: Draft, r: Draws, first: number, slots: readonly Slot[], deep: number): number {
  const floor = floorFor(s.stalls);
  const two = Math.min(1, floor / 2 / (lengthOf(slots) * deep));
  // A third story on some of them, from one or another on, as long as at least half of it is needed; then all a little shorter, if that is too much.
  const area = slots.map((q) => q.width * two * deep);
  let left = floor - 2 * area.reduce((t, v) => t + v, 0);
  const high = new Set<number>();
  const first3 = r.int(0, Math.max(0, slots.length - 1));
  for (let k = 0; k < slots.length; k++) {
    const j = (first3 + k) % slots.length;
    if (left >= area[j]! / 2) (high.add(j), (left -= area[j]!));
  }
  const fit = two * Math.min(1, floor / (floor - left));
  let homes = 0;
  slots.forEach((q, k) => {
    const stories = high.has(k) ? 3 : 2;
    const width = q.width * fit;
    s.stand("apartments", first + k, q.x, q.z, q.turn, { width, depth: deep, stories });
    homes += Math.round((width * deep * stories) / L.homeFloor);
    // (Its front looks along (−sin, −cos) of its turn.)
    const [nx, nz] = [-Math.round(Math.sin(q.turn)), -Math.round(Math.cos(q.turn))];
    const on = (v: number) => Math.min(Math.max(v, q.span[0] + H), q.span[1] - H);
    for (const e of width >= 30 ? [-0.25, 0.25] : [0]) {
      const { x, z, old } = s.door(nz ? on(q.x + e * width) : q.x + (nx * deep) / 2, nx ? on(q.z + e * width) : q.z + (nz * deep) / 2, false, [q.span[0] + H, q.span[1] - H]);
      if (old) continue;
      (q.doors ??= []).push(nz ? x : z);
      const [u, v] = [x + nx * q.walk, z + nz * q.walk];
      if (nx) s.walk(Math.min(x, u), z - H, Math.max(x, u), z + H);
      else s.walk(x - H, Math.min(z, v), x + H, Math.max(z, v));
    }
  });
  return homes;
}

/** A court: one way in, a drive all the way round with stalls on both sides, buildings outside it. On the lawn inside it more homes, or a clubhouse with a
 *  path to its door and a pool behind it. */
export function ringSite(r: Draws, p: Place, w: number, d: number): Site {
  const s = new Draft(r, w, d);
  const deep = r.in(...F.depth);
  /** From the land's edge to the ring's outer row, its lane, its inner row and the lawn. */
  const o = F.edge + deep + F.walk;
  const [a, b, c] = [o + DEEP, o + DEEP + AISLE, o + 2 * DEEP + AISLE];
  const X = (v: number) => v - w / 2;
  const gate = AISLE / 2 + L.island;
  // The way in, not always in the middle.
  const swing = Math.max(0, w / 2 - b - gate - 5 * STALL - 2 * L.island);
  const g = r.in(-swing, swing);
  // The drive.
  s.fill("asphalt", X(a), a, X(w - a), b);
  s.fill("asphalt", X(a), d - b, X(w - a), d - a);
  s.fill("asphalt", X(a), b, X(b), d - b);
  s.fill("asphalt", X(w - b), b, X(w - a), d - b);
  s.fill("asphalt", g - AISLE / 2, L.lawn, g + AISLE / 2, a);
  s.way(g, AISLE / 2);
  // Across the lawn a path from the front of the drive to its back, where the way in leads.
  const [iw, il] = [w - 2 * c, d - 2 * c];
  const m = Math.min(Math.max(g, X(c) + L.clubhouse / 2 + 3), X(w - c) - L.clubhouse / 2 - 3);
  const cut = iw > L.clubhouse + 6;
  // Rows along the drive, clear of its corners and of the way in, the inner ones parted by the path.
  const row = (alongX: boolean, from: number, to: number, mid: number, faces: 1 | -1, lawn: boolean) => {
    if (to - from < 3 * STALL + 2 * L.island) return;
    if (alongX) s.fill("asphalt", from, mid - DEEP / 2, to, mid + DEEP / 2);
    else s.fill("asphalt", mid - DEEP / 2, from, mid + DEEP / 2, to);
    s.rows(alongX, from, to, mid, faces, L.taken.flats, { lawn });
  };
  const [m0, m1] = [o + DEEP / 2, b + DEEP / 2];
  row(true, X(b), g - gate, m0, -1, false);
  row(true, g + gate, X(w - b), m0, -1, false);
  row(true, X(b), X(w - b), d - m0, 1, false);
  row(false, b, d - b, X(m0), -1, false);
  row(false, b, d - b, X(w - m0), 1, false);
  const part = H + L.islandPast;
  for (const [u, v] of cut ? [[X(c), m - part], [m + part, X(w - c)]] as const : [[X(c), X(w - c)]] as const) {
    row(true, u, v, m1, 1, true);
    row(true, u, v, d - m1, -1, true);
  }
  row(false, c, d - c, X(m1), 1, true);
  row(false, c, d - c, X(w - m1), -1, true);
  // A walk all round, at the heads of the outer stalls.
  const e0 = o - 2 * H;
  s.walk(X(e0), e0, g - AISLE / 2, o);
  s.walk(g + AISLE / 2, e0, X(w - e0), o);
  s.walk(X(e0), d - o, X(w - e0), d - e0);
  s.walk(X(e0), o, X(o), d - o);
  s.walk(X(w - o), o, X(w - e0), d - o);
  // Buildings: along the four sides, then inside.
  const e = F.edge;
  const side = e + deep + F.gap;
  const near = F.walk - 2 * H;
  const outer = [
    ...line(r, X(e), g - gate - 2, near, [X(e0), g - gate], (x) => ({ x, z: e + deep / 2, turn: FACE.back })),
    ...line(r, g + gate + 2, X(w - e), near, [g + gate, X(w - e0)], (x) => ({ x, z: e + deep / 2, turn: FACE.back })),
    ...line(r, X(e), X(w - e), near, [X(e0), X(w - e0)], (x) => ({ x, z: d - e - deep / 2, turn: FACE.road })),
    ...line(r, side, d - side, near, [e0, d - e0], (z) => ({ x: X(e + deep / 2), z, turn: FACE.right })),
    ...line(r, side, d - side, near, [e0, d - e0], (z) => ({ x: X(w - e - deep / 2), z, turn: FACE.left })),
  ];
  const [i0, i1, j0, j1] = [X(c + F.walk), X(w - c - F.walk), c + F.walk, d - c - F.walk];
  const floor = floorFor(s.stalls);
  // (Homes inside only if those outside, at three stories, aren't enough; now and then where they would be.)
  const spare = 2.9 * lengthOf(outer) * deep >= floor && r.is(0.7);
  const two = j1 - j0 >= 2 * deep + F.green;
  /** From a building inside to the walk before it. */
  const step = 2;
  const inner = spare || j1 - j0 < deep ? [] : (two ? [j0 + deep / 2, j1 - deep / 2] : [(j0 + j1) / 2]).map((z, k) => line(r, i0, i1, step, [i0, i1], (x) => ({ x, z, turn: k ? FACE.back : FACE.road })));
  while (inner.length && 2 * (lengthOf(outer) + inner.reduce((t, l) => t + lengthOf(l), 0)) * deep > 1.05 * floor) inner.pop();
  const inside = inner.flat();
  const slots = [...outer, ...inside];
  const fit = Math.min(1, floor / 2 / (lengthOf(slots) * deep));
  const homes = build(s, r, p.id, slots, deep);
  // What stands across the path: buildings inside, or the clubhouse and its pool.
  // (The path ends at the walk along the fronts, that of a second row at theirs; none leads to a back wall.)
  const [front, rear] = [inner[0], inner[1]];
  const across: [number, number][] = inside.some((q) => Math.abs(q.x - m) < (q.width * fit) / 2 + H) ? [[front![0]!.z - deep / 2 - step, rear ? rear[0]!.z + deep / 2 + step : Infinity]] : [];
  for (const l of inner) {
    if (!l.length || !cut) continue;
    // A walk along these fronts to the path.
    const [z, dir] = [l[0]!.z, l[0]!.turn === FACE.road ? -1 : 1];
    const ends = l.flatMap((q) => q.doors ?? []);
    const [lo, hi] = [Math.min(m, ...ends) - H, Math.max(m, ...ends) + H];
    const [u, v] = [z + dir * (deep / 2 + step), z + dir * (deep / 2 + step + 2 * H)];
    s.walk(lo, Math.min(u, v), m - H, Math.max(u, v));
    s.walk(m + H, Math.min(u, v), hi, Math.max(u, v));
  }
  if (!inside.length && cut) {
    const [cd, P] = [r.in(10.5, 13), L.pool];
    const [pw, pd] = [P.long + 2 * P.deck, P.wide + 2 * P.deck];
    // The pool behind it; where the lawn isn't deep enough for that, beside it.
    const [behind, beside] = [il >= cd + pd + 10, iw >= L.clubhouse + pw + 8 && il >= Math.max(cd, pd) + 10];
    if (behind || beside) {
      const z0 = d / 2 - (behind ? cd + pd : cd) / 2;
      s.stand("apartments", p.id + slots.length, m, z0 + cd / 2, FACE.road, { width: L.clubhouse, depth: cd, stories: 1 });
      s.door(m, z0);
      const px = behind ? m : m + (m > 0 ? -1 : 1) * (L.clubhouse / 2 + pw / 2);
      const pz = behind ? z0 + cd + pd / 2 : z0 + cd - pd / 2;
      s.walk(px - pw / 2, pz - pd / 2, px + pw / 2, pz + pd / 2);
      s.fill("pool", px - P.long / 2, pz - P.wide / 2, px + P.long / 2, pz + P.wide / 2);
      across.push([z0, z0 + cd + (behind ? pd : 0)]);
    }
  }
  if (cut) {
    // From the drive in front to the first thing across it, and from the last to the drive behind.
    if (!across.length) s.walk(m - H, b, m + H, d - b);
    else {
      s.walk(m - H, b, m + H, Math.min(...across.map((q) => q[0])));
      const last = Math.max(...across.map((q) => (q[1] < Infinity ? q[1] : 0)));
      if (last) s.walk(m - H, last, m + H, d - b);
    }
  }
  s.green();
  return s.at("court", p, r.is(0.5), homes, Math.round(homes * L.rate.flat));
}

/** Buildings round a lot that is open to the road: on both sides and behind it, or on some of these. `aisles` 1 to 3 toward the back, rows `long` m long. */
export function openCourt(r: Draws, p: Place, aisles: number, long: number): Site {
  const deep = r.in(...F.depth);
  const one = aisles === 1;
  const end = one ? L.lawn + Math.min(long, L.deadEnd) : L.lawn + 2 * AISLE + long;
  const field = aisles * MODULE;
  const run = r.int(8, 14);
  const lay = (x0: number, walls: { left: boolean; right: boolean }) => (s: Draft) => {
    const [a, b] = one ? [L.lawn, end] : [L.lawn + AISLE, end - AISLE];
    for (let k = 0; k <= aisles; k++) {
      const outer = k === 0 ? -1 : k === aisles ? 1 : 0;
      // (Outer rows' islands close the lanes' ends.)
      const reach = outer ? ([L.lawn - L.islandPast, end] as const) : ([a - L.islandPast, b + L.islandPast] as const);
      s.rows(false, a, b, x0 + k * MODULE - (outer * DEEP) / 2, outer, L.taken.flats, { reach, lawn: !(outer < 0 ? walls.left : outer > 0 ? walls.right : false) });
    }
  };
  const stalls = new Draft(r, 1, 1, run).count(lay(0, { left: true, right: true }));
  // Which sides have buildings: any that have room for as many homes as there are stalls for, and not twice as much.
  const [along, behind] = [end - 4 - F.edge, (l: boolean, q: boolean) => field + (l ? F.walk + deep : 0) + (q ? F.walk + deep : 0)];
  const choices = [[true, true, true], [true, false, true], [true, true, false], [false, false, true]] as const;
  const room = ([l, q, b]: (typeof choices)[number]) => ((l ? along : 0) + (q ? along : 0) + (b ? behind(l, q) : 0)) * deep;
  // (Behind a single lane alone there is no room for a building.)
  const some = choices.filter(([l, q]) => l || behind(l, q) >= F.least);
  const need = floorFor(stalls);
  const good = some.filter((q) => 3 * room(q) >= need && 2 * room(q) <= 1.35 * need);
  const [left, right, back] = good.length ? r.of(good) : [...some].sort((u, v) => Math.abs(2.4 * room(u) - need) - Math.abs(2.4 * room(v) - need))[0]!;
  const beside = F.edge + deep + F.walk;
  const [wl, wr] = [left ? beside : L.side, right ? beside : L.side];
  const w = wl + field + wr;
  const s = new Draft(r, w, end + (back ? F.walk + deep + F.edge : L.side), run);
  const x0 = -w / 2 + wl;
  const x1 = x0 + field;
  lay(x0, { left, right })(s);
  s.fill("asphalt", x0, L.lawn, x1, end);
  if (one) s.cap(false, end, x0 + DEEP, x0 + DEEP + AISLE, !back);
  // Walks at the heads of the stalls, and behind the lot.
  if (left) s.heads(x0 - 2 * H, L.lawn, x0, end);
  if (right) s.heads(x1, L.lawn, x1 + 2 * H, end);
  if (back) s.heads(left ? x0 - 2 * H : x0, end, right ? x1 + 2 * H : x1, end + 2 * H);
  const near = F.walk - 2 * H;
  const homes = build(
    s,
    r,
    p.id,
    [
      ...(left ? line(r, F.edge, end - 4, near, [L.lawn, end], (z) => ({ x: x0 - F.walk - deep / 2, z, turn: FACE.right })) : []),
      ...(right ? line(r, F.edge, end - 4, near, [L.lawn, end], (z) => ({ x: x1 + F.walk + deep / 2, z, turn: FACE.left })) : []),
      ...(back ? line(r, left ? -w / 2 + F.edge : x0, right ? w / 2 - F.edge : x1, near, [x0, x1], (x) => ({ x, z: end + F.walk + deep / 2, turn: FACE.road })) : []),
    ],
    deep,
  );
  s.way(x0 + DEEP + AISLE / 2 + r.int(0, aisles - 1) * MODULE, AISLE / 2);
  s.green();
  return s.at("court", p, r.is(0.5), homes, Math.round(homes * L.rate.flat));
}

/** Buildings in rows along the road, two and two with a lot between them, a lawn between one pair and the next; one drive along the side to all of them. */
export function rowCourt(r: Draws, p: Place, pairs: number, long: number): Site {
  const deep = r.in(...F.depth);
  const green = r.in(12, 18);
  const bay = 2 * (deep + F.walk) + MODULE;
  const w = L.side + AISLE + long + F.edge;
  const s = new Draft(r, w, 2 * F.edge + pairs * bay + (pairs - 1) * green);
  const x0 = -w / 2 + L.side;
  const xd = x0 + AISLE;
  const x1 = xd + long;
  const slots: Slot[] = [];
  const near = F.walk - 2 * H;
  for (let k = 0; k < pairs; k++) {
    const z0 = F.edge + k * (bay + green);
    const [a, b] = [z0 + deep + F.walk, z0 + deep + F.walk + MODULE];
    const last = k === pairs - 1;
    s.fill("asphalt", xd, a, x1, b);
    s.rows(true, xd, x1, a + DEEP / 2, -1, L.taken.flats, { lawn: false, reach: [xd, x1 + L.islandPast] });
    // (The last row goes on across the drive's end.)
    s.rows(true, last ? x0 : xd, x1, b - DEEP / 2, 1, L.taken.flats, { lawn: false, reach: [last ? x0 - L.islandPast : xd, x1 + L.islandPast] });
    s.cap(true, x1, a + DEEP, b - DEEP);
    s.heads(xd, a - 2 * H, x1, a);
    s.heads(last ? x0 : xd, b, x1, b + 2 * H);
    if (last) s.fill("asphalt", x0, L.lawn, xd, b);
    slots.push(...line(r, xd + 4, x1, near, [xd, x1], (x) => ({ x, z: z0 + deep / 2, turn: FACE.back })), ...line(r, last ? x0 : xd + 4, x1, near, [last ? x0 : xd, x1], (x) => ({ x, z: b + F.walk + deep / 2, turn: FACE.road })));
  }
  const homes = build(s, r, p.id, slots, deep);
  s.way(x0 + AISLE / 2, AISLE / 2);
  s.green();
  return s.at("court", p, r.is(0.5), homes, Math.round(homes * L.rate.flat));
}
