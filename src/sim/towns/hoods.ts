/**
 * The neighborhoods of a tile (Spec 24, Slice B): from the 1950s on its land for homes is one to four of them, cut along property lines, each with
 * streets of its own. Those side by side never have the same layout in the same direction. From the plan alone, like everything in a tile.
 */
import { TILE, TOWN_HOODS as H, TOWN_STREETS as T } from "../../config/towns";
import type { Age } from "../../config/towns";
import { draws, FOR } from "./draws";
import type { Draws } from "./draws";
import { looksFor, needsRoom } from "./layouts";
import type { Look } from "./layouts";
import type { Plot } from "./plots";
import type { TilePlan } from "./tile";

/** A neighborhood: its land, and how its streets are laid on it. */
export interface Hood extends Plot {
  look: Look;
}

/** Where a stretch of land may be cut in two, so that streets with homes on both sides fill either part: m from its start. */
const cutsOf = (l: number): number[] =>
  Array.from({ length: Math.ceil(l / T.rows) }, (_, k) => T.behindArterial + T.behindLots + k * T.rows).filter((d) => d >= H.least && l - d >= H.least);

/** A plot in one, two, three or four. */
function cut(p: Plot, r: Draws): Plot[] {
  const once = (o: Plot, alongX: boolean): Plot[] => {
    const at = cutsOf(alongX ? o.w : o.h);
    if (!at.length) return [o];
    const d = r.of(at) + r.in(-H.off, H.off);
    return alongX ? [{ ...o, w: d }, { ...o, x: o.x + d, w: o.w - d }] : [{ ...o, h: d }, { ...o, z: o.z + d, h: o.h - d }];
  };
  const [both, one] = [cutsOf(p.w).length && cutsOf(p.h).length, cutsOf(p.w).length || cutsOf(p.h).length];
  if (p.roomy || !one) return [p];
  const n = r();
  if (n < H.whole) return [p];
  const alongX = both ? r.is(0.5) : cutsOf(p.w).length > 0;
  const halves = once(p, alongX);
  if (!both || n < H.whole + H.two) return halves;
  const first = r.int(0, 1);
  return halves.flatMap((o, k) => (n < H.whole + H.two + H.three && k !== first ? [o] : once(o, !alongX)));
}

/** Whether two pieces of land share a side, more than a corner of it. */
export function touching(a: Plot, b: Plot): boolean {
  const [u, v] = [Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), Math.min(a.z + a.h, b.z + b.h) - Math.max(a.z, b.z)];
  return Math.min(u, v) > -1 && Math.max(u, v) > 40;
}
const alike = (a: Look, b: Look): boolean => a.layout === b.layout && a.turned === b.turned;

/** A tile's neighborhoods, none like one of these beside it. */
function choose(p: TilePlan, i: number, j: number, age: Age, beside: readonly Hood[]): Hood[] {
  const r = draws(p.number, FOR.hoods, i, j);
  const whole = { x: p.x0 + i * TILE, z: p.z0 + j * TILE, w: TILE, h: TILE, roomy: false };
  const out: Hood[] = [];
  for (const o of (p.plotsOf?.(i, j) ?? [whole]).flatMap((q) => cut(q, r))) {
    const f = o.roomy ? T.roomy : 1;
    const near = [...beside, ...out].filter((q) => touching(o, q));
    const all = looksFor(age, o.w / f, o.h / f);
    const other = all.filter((l) => !near.some((q) => alike(q.look, l)));
    const quite = other.filter((l) => !near.some((q) => q.look.layout === l.layout));
    const from = quite.length ? quite : other.length ? other : all;
    // (Those that need more land than a small one has come twice as often where there is room.)
    out.push({ ...o, look: from.length ? r.of([...from, ...from.filter((l) => needsRoom(age, l))]) : { layout: 0, turned: o.h > o.w } });
  }
  return out;
}

/** The neighborhoods of tile (i, j); none before 1950, where one grid runs through all of it. Every other tile, as on a chessboard, chooses freely; those
 *  between avoid what their neighbors have. */
export function hoodsOf(p: TilePlan, i: number, j: number): Hood[] {
  const age = p.ageAt(i, j);
  if (!age) return [];
  const beside = (i + j) % 2 ? ([[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]] as const).flatMap(([a, b]) => (p.ageAt(a, b) === age ? choose(p, a, b, age, []) : [])) : [];
  return choose(p, i, j, age, beside);
}
