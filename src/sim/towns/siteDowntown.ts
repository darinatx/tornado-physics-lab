/**
 * A block of a medium city's downtown or of the old blocks round it (Spec 24, Slice F: downtown blocks and shops along main roads), from curb to curb: buildings on
 * all four sides, by the city's middle wall to wall and looser the farther out, and inside a lane from one side street to the other with stalls along it. On paper
 * as everywhere: X along its two long sides, Z across.
 */
import { DOWNTOWN as D, LOTS as L } from "../../config/towns";
import type { Draws } from "./draws";
import { DEEP, Draft, FACE, MODULE, STALL } from "./siteDraft";
import type { Place, Site } from "./siteDraft";

/** What the plan says of a block: its size from curb to curb, how far out it counts (0: at the city's middle, 1: at downtown's edge, up to 2 round it), whether a small
 *  lot may open in its rows, along which of its sides cars may stand (front, right, back, left: none on a main road), and its high-rise. */
export interface DowntownPlan {
  w: number;
  d: number;
  out: number;
  lots: boolean;
  curbs: readonly [boolean, boolean, boolean, boolean];
  tower?: { x0: number; x1: number; z0: number; z1: number; stories: number } | undefined;
}

/** What opens between two buildings of a row: a small lot, a green, a side yard of grass or one that is a paved way through. */
type Gap = "lot" | "green" | "yard" | "pass";
/** A building of a row, from u to v along it, so deep; or the gap between two (no kind). */
interface Part {
  u: number;
  v: number;
  deep: number;
  kind: "oldBrick" | "lowRise" | "midRise" | null;
  stories: number;
  gap?: Gap;
  tower?: true;
}
const PATH = 2 * L.pathHalf;
/** Between a share by the city's middle and one at downtown's edge. */
const from = ([a, b]: readonly [number, number], out: number) => a + (b - a) * Math.min(1, out);
/** Between shares by the middle, at downtown's edge and in the loosest blocks round it. */
const share = ([a, b, c]: readonly [number, number, number], out: number) => (out < 1 ? a + (b - a) * out : b + (c - b) * (out - 1));
const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

/** What stands next in a row with so much room left. */
function pick(r: Draws, left: number, out: number, tall: boolean): Pick<Part, "kind" | "stories"> & { width: number } {
  const [u, v] = [r(), r()];
  const low = from(D.low.share, out);
  const rise = ([a, b]: readonly [readonly [number, number], readonly [number, number]], first: number) => (v < from([a[0], b[0]], out) ? first : v < from([a[1], b[1]], out) ? first + 1 : first + 2);
  const chance = tall ? D.tall.share * Math.max(0, 1 - out) : 0;
  const some = u < chance && left >= D.tall.width[0] ? D.tall : u < chance + low && left >= D.low.width[0] ? D.low : D.old;
  const [least, most] = some.width;
  let width = Math.min(left, r.in(least, most));
  // (Nothing narrower than the narrowest shop is left over.)
  const rest = left - width;
  if (rest > 0 && rest < D.old.width[0]) width = left <= most ? left : left - D.old.width[0];
  if (some === D.tall) return { kind: "midRise", stories: r.int(...D.tall.stories), width };
  if (some === D.low) return { kind: "lowRise", stories: rise(D.low.stories, 2), width };
  return { kind: "oldBrick", stories: rise(D.old.stories, 1), width };
}

export function downtownBlock(r: Draws, p: Place, o: DowntownPlan): Site {
  const s = new Draft(r, o.w, o.d);
  const { walk } = D;
  const [x0, x1, z0, z1] = [-o.w / 2 + walk, o.w / 2 - walk, walk, o.d - walk];
  const t = o.tower;
  const inFront = !!t && t.z0 + t.z1 < o.d;

  // How deep the two rows are, and where the lane runs between them: nearer to one of them, so that a shop fits beside its end.
  const court = r.in(...D.court);
  const both = z1 - z0 - court;
  const front = r.in(Math.max(D.row[0], both - D.row[1]), Math.min(D.row[1], both - D.row[0]));
  const shop = L.wayHalf + PATH + D.ends.width[0];
  let mid = z0 + front + (court > 2 * shop ? r.in(shop, court - shop) : r.is(0.5) ? shop : court - shop);
  if (t) mid = inFront ? Math.max(mid, t.z1 + PATH + L.wayHalf) : Math.min(mid, t.z0 - PATH - L.wayHalf);
  const ends = [r.in(...D.ends.depth), r.in(...D.ends.depth)] as const;
  // (Nothing opens in a row beside those, where it would end at their walls.)
  const inner = [x0 + ends[0] + D.ends.clear, x1 - ends[1] - D.ends.clear] as const;

  let tall = true;
  /** A row, by how far its buildings reach from the sidewalk; `free`: from there to the lane's walk. */
  const row = (k: 0 | 1, usual: number): Part[] => {
    const free = (k ? z1 - mid : mid - z0) - L.wayHalf - PATH;
    // (Where the high-rise pushed the lane over, no stalls stand behind this row.)
    const most = Math.min(usual, free - DEEP >= D.old.depth[0] ? free - DEEP : free);
    const corner = [most - r.in(0, D.vary), most - r.in(0, D.vary)];
    const parts: Part[] = [];
    const run = (from: number, to: number) => {
      for (let u = from; to - u > D.old.width[0] - 0.01; ) {
        const { width, kind, stories } = pick(r, to - u, o.out, tall && most >= D.tall.least);
        if (kind === "midRise") tall = false;
        // (Behind a corner the shop at the block's short side stands against its neighbors: all of them end at one line.)
        const deep = u < x0 + ends[0] ? corner[0]! : u + width > x1 - ends[1] ? corner[1]! : most - r.in(0, D.vary);
        parts.push({ u, v: u + width, kind, stories, deep: Math.min(most, clamp(deep, kind === "midRise" ? [D.tall.least, D.row[1]] : kind === "lowRise" ? D.low.depth : D.old.depth)) });
        u += width;
        const yard = r.in(D.yard.width[0], share(D.yard.width[1], o.out));
        if (r.is(share(D.yard.share, o.out)) && u > inner[0] && u + yard < inner[1] && to - u - yard >= D.old.width[0]) parts.push({ u, v: (u += yard), deep: 0, kind: null, stories: 0, gap: yard > D.yard.paved ? "yard" : "pass" });
      }
    };
    // What opens in the row: in its middle part, or a small lot and a green in a half each.
    const gaps = ([["lot", o.lots ? D.gap.share : null], ["green", D.green.share]] as const).filter(([, l]) => r.is(l ? share(l, o.out) : 0)).map(([gap]) => ({ gap, most: gap === "lot" ? MODULE + 2 * D.gap.walk : r.in(D.green.width[0], share(D.green.width[1], o.out)) }));
    if (r.is(0.5)) gaps.reverse();
    const own = t && inFront === (k === 0) ? t : null;
    if (own) {
      run(x0, own.x0);
      parts.push({ u: own.x0, v: own.x1, deep: k ? z1 - own.z0 : own.z1 - z0, kind: "midRise", stories: own.stories, tower: true });
      run(own.x1, x1);
    } else {
      let u = x0;
      gaps.forEach(({ gap, most }, m) => {
        const [a, b] = gaps.length === 1 ? [0.3, 0.7] : m ? [0.58, 0.82] : [0.18, 0.42];
        const [from, to] = [Math.max(inner[0], x0 + a * (x1 - x0)), Math.min(inner[1], x0 + b * (x1 - x0))];
        const wide = Math.min(most, to - from);
        const at = r.in(from, to - wide);
        run(u, at);
        parts.push({ u: at, v: at + wide, deep: 0, kind: null, stories: 0, gap });
        u = at + wide;
      });
      run(u, x1);
    }
    return parts;
  };
  const rows = [row(0, front), row(1, both - front)] as const;

  // Sidewalks, parted where a drive crosses them.
  const gate = rows.map((l) => l.find((q) => q.gap === "lot")).map((q) => (q ? (q.u + q.v) / 2 : null));
  for (const k of [0, 1] as const) {
    const [a, b] = k ? [z1, o.d] : [0, z0];
    const g = gate[k];
    if (g == null) s.walk(-o.w / 2, a, o.w / 2, b);
    else s.walk(-o.w / 2, a, g - L.wayHalf, b), s.walk(g + L.wayHalf, a, o.w / 2, b);
  }
  for (const [a, b] of [[-o.w / 2, x0], [x1, o.w / 2]] as const) s.walk(a, z0, b, mid - L.wayHalf), s.walk(a, mid + L.wayHalf, b, z1);
  s.fill("asphalt", x0, mid - L.wayHalf, x1, mid + L.wayHalf);
  s.sideWay(-1, mid, walk);
  s.sideWay(1, mid, walk);

  const stand = (kind: Exclude<Part["kind"], null>, x: number, z: number, turn: number, width: number, depth: number, stories: number, door: [number, number]) => {
    s.stand(kind, p.id + s.blocks.length, x, z, turn, { width: width - 0.05, depth, stories });
    s.door(...door, kind !== "oldBrick");
  };
  rows.forEach((list, k) => {
    /** So far from this row's sidewalk toward the lane, as a place across the block. */
    const at = (v: number) => (k ? z1 - v : z0 + v);
    /** A strip over this rectangle, given from the sidewalk inward. */
    const over = (f: (u0: number, w0: number, u1: number, w1: number) => void) => (u0: number, v0: number, u1: number, v1: number) => f(u0, Math.min(at(v0), at(v1)), u1, Math.max(at(v0), at(v1)));
    const paths = over((...q) => s.walk(...q));
    const lots = over((...q) => s.fill("asphalt", ...q));
    const lane = (k ? z1 - mid : mid - z0) - L.wayHalf;
    const heads = lane - DEEP;
    for (const q of list) {
      if (!q.kind) continue;
      const c = (q.u + q.v) / 2;
      const depth = q.tower ? t!.z1 - t!.z0 : q.deep;
      stand(q.kind, c, at(q.deep - depth / 2), k ? FACE.back : FACE.road, q.v - q.u, depth, q.stories, [c, at(q.deep - depth)]);
      // (A high-rise on a wider road stands a little back from the sidewalk: paved, too.)
      paths(q.u, 0, q.v, q.deep - depth);
    }
    // Beside the drive at either end a shop that faces the side street, where one fits.
    const ground = (x: number) => list.find((q) => x >= q.u && x < q.v);
    const shops = ([[x0, 1, 0], [x1, -1, 1]] as const).map(([x, way, e]) => {
      if (!r.is(share(D.ends.share, o.out))) return false;
      const deep = Math.max(ground(x + 0.1 * way)?.deep ?? 0, ground(x + (ends[e] - 0.1) * way)?.deep ?? 0) + (ground(x + 0.1 * way) ? 0.05 : 0);
      const width = lane - PATH - deep;
      if (width < D.ends.width[0] || width > D.ends.width[1] || !ground(x + 0.1 * way)) return false;
      const { kind, stories } = width > D.old.width[1] ? { kind: "lowRise" as const, stories: 2 } : pick(r, Math.min(width, D.low.width[0] - 0.1), o.out, false);
      const c = at(deep + width / 2);
      stand(kind!, x + (way * ends[e]) / 2, c, way > 0 ? FACE.left : FACE.right, width, ends[e], stories, [x, c]);
      paths(way > 0 ? x : x - ends[e], lane - PATH, way > 0 ? x + ends[e] : x, lane);
      return true;
    });
    const [a, b] = [shops[0] ? x0 + ends[0] : x0, shops[1] ? x1 - ends[1] : x1];
    // Stalls wherever the back walls leave room for them and a walk along their heads.
    const [from, to] = [a + (shops[0] ? PATH : D.ends.open), b - (shops[1] ? PATH : D.ends.open)];
    const g = gate[k];
    const runs: [number, number][] = [];
    for (const q of [...list, { u: x1, v: Infinity, deep: Infinity, kind: null } as Part]) {
      const fits = q.deep <= heads - PATH + 1e-6;
      const last = runs[runs.length - 1];
      if (fits && last && last[1] >= q.u - 0.01) last[1] = q.v;
      else if (fits) runs.push([q.u, q.v]);
    }
    const stalls = runs
      .flatMap(([u, v]): [number, number][] => (g != null && g > u && g < v ? [[u, g - L.wayHalf], [g + L.wayHalf, v]] : [[u, v]]))
      .map(([u, v]): [number, number] => [Math.max(u, from), Math.min(v, to)])
      .filter(([u, v]) => v - u >= 3 * STALL + 2 * L.island);
    for (const [u, v] of stalls) {
      lots(u, heads, v, lane);
      s.rows(true, u, v, at(heads + DEEP / 2), k ? 1 : -1, D.taken, { lawn: false, reach: [u, v] });
    }
    // The ground behind the buildings, paved for walking up to the stalls or the lane.
    // (Where no shop stands across the block's end: grass there, up to the walk beside the stalls.)
    const lawns = [shops[0] ? x0 : x0 + D.ends.open - PATH, shops[1] ? x1 : x1 - D.ends.open + PATH] as const;
    const cuts = [...new Set([a, b, ...lawns, ...list.flatMap((q) => [q.u, q.v]), ...stalls.flat(), ...(g != null ? [g - L.wayHalf, g + L.wayHalf] : [])])].filter((x) => x >= a && x <= b).sort((u, v) => u - v);
    let open: [number, number, number, number] | null = null;
    const close = () => open && paths(...open);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [u, v] = [cuts[i]!, cuts[i + 1]!];
      if (v - u < 1e-6) continue;
      const m = (u + v) / 2;
      const q = ground(m);
      const lot = q?.gap === "lot";
      const line = stalls.some(([c, d]) => m > c && m < d) ? heads : lane;
      // (Behind a green or a yard only the walk along the stalls or the lane.)
      const lawn = m < lawns[0] || m > lawns[1] || !(q?.kind || q?.gap === "pass");
      const next: [number, number, number, number] = [u, lawn ? line - PATH : q!.deep, v, line];
      if (lot || (g != null && Math.abs(m - g) < L.wayHalf)) {
        close();
        open = null;
      } else if (open && Math.abs(open[1] - next[1]) < 1e-6 && Math.abs(open[3] - next[3]) < 1e-6) open[2] = v;
      else close(), (open = next);
    }
    close();
    for (const [k, x] of [[0, (x0 + lawns[0]) / 2], [1, (x1 + lawns[1]) / 2]] as const) {
      const wall = Math.max(...list.map((q) => (q.v > x - D.ends.tree && q.u < x + D.ends.tree ? q.deep : 0)));
      if (!shops[k] && lane - PATH - wall > D.ends.tree + 2) s.trees.push({ x, z: at(wall + D.ends.tree) });
    }
    // A green between two buildings: a walk along one of them through to the lot behind, and a row of trees.
    const green = list.find((q) => q.gap === "green");
    if (green) {
      const end = cuts.length ? Math.min(...cuts.slice(0, -1).map((u, i) => [(u + cuts[i + 1]!) / 2]).filter(([m]) => m! > green.u && m! < green.v).map(([m]) => (stalls.some(([c, d]) => m! > c && m! < d) ? heads : lane) - PATH)) : lane - PATH;
      const left = r.is(0.5);
      paths(left ? green.u : green.v - PATH, 0, left ? green.u + PATH : green.v, end);
      const [c, n] = [(green.u + green.v) / 2 + (left ? PATH / 2 : -PATH / 2), Math.max(1, Math.floor((end - 5) / D.green.trees))];
      for (let m = 0; m < n; m++) s.trees.push({ x: c + r.in(-0.8, 0.8), z: at(((m + 0.5) * end) / n) });
    }
    // The small lot between two buildings: a row on both sides of its lane, which goes on to the one behind.
    const gap = list.find((q) => q.gap === "lot");
    if (gap && g != null) {
      const [l, m] = [gap.u + D.gap.walk, gap.v - D.gap.walk];
      paths(gap.u, 0, l, heads);
      paths(m, 0, gap.v, heads);
      lots(l, 0, m, heads);
      lots(g - L.wayHalf, heads, g + L.wayHalf, lane);
      const [w0, w1] = [Math.min(at(0), at(heads)), Math.max(at(0), at(heads))];
      s.rows(false, w0, w1, l + DEEP / 2, -1, D.taken, { lawn: false, reach: [w0, w1] });
      s.rows(false, w0, w1, m - DEEP / 2, 1, D.taken, { lawn: false, reach: [w0, w1] });
      // (Where no stalls stand beside it at the lane: walks.)
      for (const [u, v] of [[gap.u, g - L.wayHalf], [g + L.wayHalf, gap.v]] as const) if (!stalls.some(([c, d]) => c < v - 0.1 && d > u + 0.1)) paths(u, heads, v, lane);
      if (k) s.ways.push({ x: g, z: z1 - L.islandPast, dx: 0, dz: 1, half: L.wayHalf, lot: "asphalt" });
      else s.way(g, L.wayHalf, walk);
    }
  });

  // Cars at the curbs: front, right, back, left, each with the road on its left as one looks along it.
  const sides = [
    { long: o.w, x: -o.w / 2, z: 0, dx: 1, dz: 0, cut: gate[0] },
    { long: o.d, x: o.w / 2, z: 0, dx: 0, dz: 1, cut: mid },
    { long: o.w, x: o.w / 2, z: o.d, dx: -1, dz: 0, cut: gate[1] },
    { long: o.d, x: -o.w / 2, z: o.d, dx: 0, dz: -1, cut: mid },
  ];
  const C = L.curbside;
  sides.forEach((q, k) => {
    /** A place on this side of the block, as meters along it. */
    const along = (v: number) => (v - (q.dx ? q.x : q.z)) * (q.dx || q.dz);
    const cut = q.cut == null ? null : along(q.cut);
    const spans = cut === null ? [[C.corner, q.long - C.corner]] : [[C.corner, cut - L.wayHalf - C.drive], [cut + L.wayHalf + C.drive, q.long - C.corner]];
    if (o.curbs[k]) for (const [a, b] of spans) if (b! - a! > C.place) s.curbside.push({ x: q.x + a! * q.dx, z: q.z + a! * q.dz, dx: q.dx, dz: q.dz, length: b! - a! });
  });
  return s.at("downtown", p, false, 0, s.stalls);
}
