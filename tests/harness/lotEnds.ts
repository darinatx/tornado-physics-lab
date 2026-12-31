/** Checks of a site as someone sees it who drives or walks there (Spec 24, TOWN-54, TOWN-55): no lane that runs out into the lawn, a walk to every door. */
import { LOTS } from "../../src/config/towns";
import { ENTRY } from "../../src/config/blockTypes";
import { bayOpening } from "../../src/core/blocks/contact";
import { createBlockBuilding } from "../../src/core/blocks/damage";
import { bayCenter, blockToWorld, streetFace } from "../../src/core/blocks/layout";
import type { BlockSpec } from "../../src/core/blocks/types";
import { LOCAL_NORMALS } from "../../src/core/damage/layout";
import type { LotPad, Site } from "../../src/sim/towns/sites";
import { boxOfBlock, boxOfPad, inBox, overlap } from "./lots";
import type { Box } from "./lots";

/** Where a building's entry doors are, a little way out of the wall (m). */
const doorsOf = (b: BlockSpec, out: number) =>
  (b.entries ?? []).map((e) => {
    const [c, n] = [bayCenter(b, e, 0), LOCAL_NORMALS[e.face]!];
    return { e, ...blockToWorld(b, c.x + out * n.x, 0, c.z + out * n.z) };
  });
/** What is wrong with a site's doors: a path ends at each, each lies at a walk, and none in a window. */
function doorFaults(s: Site): string[] {
  const out: string[] = [];
  const pools = s.pads.filter((p) => p.kind === "pool").map(boxOfPad);
  const walks = s.pads.filter((p) => p.walk).map(boxOfPad).filter((w) => !pools.some((q) => overlap(w, q)));
  const along = [...s.blocks.map(boxOfBlock), ...s.pads.filter((p) => p.kind === "asphalt" || p.kind === "concrete").map(boxOfPad)];
  for (const b of s.blocks) {
    const doors = doorsOf(b, 0.4);
    for (const d of doors) if (!walks.some((w) => inBox(w, d.x, d.z, 0.05))) out.push(`a door without a walk (${b.type})`);
    for (const w of walks) {
      const ends = [1, -1].filter((e) => inBox(boxOfBlock(b), w.x + e * (w.a + 0.2) * w.dx, w.z + e * (w.a + 0.2) * w.dz) && w.b < 1);
      // (One with a wall, pavement or another walk right along its side there is no path to a door: the ground between a building and its lot.)
      const strip = (e: number) => [1, -1].some((o) => along.some((q) => overlap({ ...w, x: w.x + e * (w.a - 0.5) * w.dx + o * (w.b + 0.1) * w.dz, z: w.z + e * (w.a - 0.5) * w.dz - o * (w.b + 0.1) * w.dx, a: 0.3, b: 0.1 }, q)));
      for (const e of ends) if (!strip(e) && !doors.some((d) => Math.hypot(d.x - (w.x + e * (w.a - 0.4) * w.dx), d.z - (w.z + e * (w.a - 0.4) * w.dz)) < 0.4)) out.push(`a path to a bare wall (${b.type})`);
    }
    const list = b.entries ?? [];
    if (list.some((e, k) => list.some((o, m) => m < k && o.face === e.face && Math.abs(o.u - e.u) < LOTS.doorsApart))) out.push(`two doors close together (${b.type})`);
    // (Shops' and offices' fronts are glass, and their doors stand in it.)
    if (["oldBrick", "lowRise", "midRise"].includes(b.type)) continue;
    const built = createBlockBuilding(b);
    built.bays.forEach((w, i) => {
      const o = bayOpening(built, i);
      if (o && o.y0 < ENTRY.height && doors.some(({ e }) => e.face === w.face && Math.abs(e.u - w.u) < o.half + e.width / 2)) out.push(`a door in a window (${b.type})`);
    });
  }
  const parts = new Map<number, BlockSpec[]>();
  for (const b of s.blocks) parts.set(b.group ?? b.id, [...(parts.get(b.group ?? b.id) ?? []), b]);
  // (Shops and large stores have their fronts of glass, small works their overhead doors.)
  for (const list of parts.values()) if (!list.some((b) => b.entries?.length) && !["stripMall", "bigBox"].includes(list[0]!.type) && s.kind !== "yard") out.push(`a building without a door (${list[0]!.type})`);
  return out;
}

/** A site's ground in squares `step` m wide, along its own axes: what of it can be driven on. */
export interface Ground {
  step: number;
  nx: number;
  nz: number;
  /** 0: lawn, walk or wall; 1: open pavement; 2: a stall; 3: an island. */
  of: Uint8Array;
  /** A walk lies there. */
  walk: Uint8Array;
}
const local = (s: Site, x: number, z: number): [number, number] => {
  const [c, i] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  const [u, w] = [x - s.x, z - s.z];
  return [u * c - w * i, u * i + w * c];
};
/** A pad's rectangle along the site's own axes: [x0, z0, x1, z1]. */
export function localRect(s: Site, p: Pick<LotPad, "x" | "z" | "dx" | "dz" | "length" | "half">): [number, number, number, number] {
  const [ax, az] = local(s, p.x + p.half * p.dz, p.z - p.half * p.dx);
  const [bx, bz] = local(s, p.x + p.length * p.dx - p.half * p.dz, p.z + p.length * p.dz + p.half * p.dx);
  return [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
}
export function groundOf(s: Site, step = 0.5): Ground {
  const [nx, nz] = [Math.ceil(s.w / step), Math.ceil(s.d / step)];
  const of = new Uint8Array(nx * nz);
  const walk = new Uint8Array(nx * nz);
  const paint = (p: LotPad, to: Uint8Array, v: number) => {
    const [x0, z0, x1, z1] = localRect(s, p);
    const e = 1e-6;
    for (let b = Math.max(0, Math.ceil(z0 / step - 0.5 - e)); b < Math.min(nz, z1 / step - 0.5 + e); b++)
      for (let a = Math.max(0, Math.ceil((x0 + s.w / 2) / step - 0.5 - e)); a < Math.min(nx, (x1 + s.w / 2) / step - 0.5 + e); a++) to[a + b * nx] = v;
  };
  const kinds = (f: (p: LotPad) => boolean) => s.pads.filter(f);
  for (const p of kinds((q) => (q.kind === "asphalt" || q.kind === "concrete") && !q.walk)) paint(p, of, 1);
  // (A car's place by a mobile home is a stall, not a lane.)
  for (const p of kinds((q) => q.car !== undefined)) paint(p, of, 2);
  for (const p of kinds((q) => !!q.walk)) paint(p, walk, 1);
  for (const p of kinds((q) => q.kind === "stalls")) paint(p, of, 2);
  for (const p of kinds((q) => q.kind === "island")) paint(p, of, 3);
  return { step, nx, nz, of, walk };
}

/** Lanes that run out into the lawn: a stretch of the pavement's edge no wider than a lane, at the end of a way to drive, with neither curb nor stall,
 *  walk or road there. In words, with the place along the site's own axes. */
export function openEnds(s: Site): string[] {
  const g = groundOf(s);
  const [WIDE, DEEP] = [9 / g.step, 9 / g.step];
  const at = (a: number, b: number) => (a < 0 || b < 0 || a >= g.nx || b >= g.nz ? 0 : g.of[a + b * g.nx]!);
  // (Which way each goes and where, along the site's own axes.)
  const ways = s.ways.map((w) => {
    const [x, z] = local(s, w.x, w.z);
    const [u, v] = local(s, w.x + w.dx, w.z + w.dz);
    return { x, z, dx: Math.round(u - x), dz: Math.round(v - z), half: w.half };
  });
  const out: string[] = [];
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const done = new Set<number>();
    for (let b = 0; b < g.nz; b++)
      for (let a = 0; a < g.nx; a++) {
        const k = a + b * g.nx;
        const edge = (i: number, j: number) => at(i, j) === 1 && at(i + nx, j + nz) === 0 && !(i + nx >= 0 && j + nz >= 0 && i + nx < g.nx && j + nz < g.nz && g.walk[i + nx + (j + nz) * g.nx]);
        if (done.has(k) || !edge(a, b)) continue;
        // (Along the edge: how wide the open pavement is there, and how much of that has the lawn before it.)
        const [tx, tz] = [Math.abs(nz), Math.abs(nx)];
        let [lo, hi, bare] = [0, 0, 0];
        while (at(a + (hi + 1) * tx, b + (hi + 1) * tz) === 1) hi++;
        while (at(a + (lo - 1) * tx, b + (lo - 1) * tz) === 1) lo--;
        for (let q = lo; q <= hi; q++) if (edge(a + q * tx, b + q * tz)) (done.add(k + q * (tx + tz * g.nx)), bare++);
        const wide = hi - lo + 1;
        if (wide > WIDE || bare < 2) continue;
        const [ma, mb] = [a + Math.round((lo + hi) / 2) * tx, b + Math.round((lo + hi) / 2) * tz];
        let far = 0;
        while (at(ma - far * nx, mb - far * nz) === 1) far++;
        const x = (ma + 0.5) * g.step - s.w / 2;
        const z = (mb + 0.5) * g.step;
        if (far < DEEP || ways.some((w) => w.dx === nx && w.dz === nz && Math.abs(nx ? w.z - z : w.x - x) < w.half + 1)) continue;
        out.push(`a lane runs out into the lawn at ${x.toFixed(0)}, ${((mb + 0.5) * g.step).toFixed(0)}`);
      }
  }
  return out;
}

/** The strip along the wall a building shows the street, or along any of its walls. */
const beside = (b: BlockSpec, face: "front" | "any"): Box[] => {
  const strip = (lx: number, lz: number, a: number, c: number): Box => {
    const p = blockToWorld(b, lx, 0, lz);
    return { ...boxOfBlock(b), x: p.x, z: p.z, a, b: c };
  };
  // (By the numbers of the walls: 3 is the front.)
  const all = [strip(b.width / 2 + 0.1, 0, 0.1, 0.45 * b.depth), strip(0, b.depth / 2 + 0.1, 0.45 * b.width, 0.1), strip(-b.width / 2 - 0.1, 0, 0.1, 0.45 * b.depth), strip(0, -b.depth / 2 - 0.1, 0.45 * b.width, 0.1)];
  return face === "front" ? [all[streetFace(b)]!] : all;
};
/** Buildings no walk leads to from where one parks, and walks that end in the grass. */
export function walkFaults(s: Site): string[] {
  const out: string[] = [];
  const walks = s.pads.filter((p) => p.walk).map(boxOfPad);
  const lot = s.pads.filter((p) => (p.kind === "asphalt" || p.kind === "concrete") && !p.walk).map(boxOfPad);
  const walls = s.blocks.map(boxOfBlock);
  const pools = s.pads.filter((p) => p.kind === "pool").map(boxOfPad);
  const wider = (b: Box, by: number): Box => ({ ...b, a: b.a + by, b: b.b + by });
  const joined = walks.map((w) => lot.some((q) => overlap(wider(w, 0.05), q)));
  for (let more = true; more; ) {
    more = false;
    walks.forEach((w, k) => {
      if (joined[k] || !walks.some((q, m) => joined[m] && overlap(wider(w, 0.05), q))) return;
      joined[k] = more = true;
    });
  }
  walks.forEach((w, k) => {
    if (!joined[k]) out.push("a walk that leads to no lot");
    // Each end has a reason to be there: in its last meter a stall, a place for buses, a shop's front or another walk beside it, or straight on a wall or
    // another walk; a door in the wall it runs along, no more than a few steps from its end; pavement only for a path that comes from a door, or where a walk goes on across it.
    // (A pool's deck is no path.)
    if (w.a <= 1.5 * w.b || pools.some((q) => overlap(w, q))) return;
    const more = walks.filter((_, m) => m !== k);
    const shops = s.blocks.filter((b) => ["stripMall", "bigBox", "oldBrick"].includes(b.type)).map(boxOfBlock);
    const stalls = s.pads.filter((p) => (p.kind === "stalls" && !p.trailers) || p.buses).map(boxOfPad);
    const paved = [...lot, ...s.ways.map((v) => boxOfPad({ ...v, kind: "asphalt", length: LOTS.main.walk }))];
    const near = (e: number, along: number, over: number, a: number, b: number): Box => ({ ...w, x: w.x + e * along * w.dx + over * w.dz, z: w.z + e * along * w.dz - over * w.dx, a, b });
    const doors = s.blocks.flatMap((b) => doorsOf(b, 0.4));
    const path = !stalls.some((q) => overlap(wider(w, 0.2), q));
    for (const e of [1, -1]) {
      const by = [near(e, w.a - 0.5, w.b + 0.1, 0.5, 0.1), near(e, w.a - 0.5, -w.b - 0.1, 0.5, 0.1)];
      const on = near(e, w.a + 0.1, 0, 0.1, 0.8 * w.b);
      const fine =
        by.some((t) => [...stalls, ...shops, ...more].some((q) => overlap(t, q))) ||
        [...walls, ...more].some((q) => overlap(on, q)) ||
        doors.some((d) => inBox(near(e, w.a - 1.5, 0, 1.5, w.b), d.x, d.z)) ||
        (paved.some((q) => overlap(on, q)) && (path || more.some((q) => overlap(near(e, w.a + 6, 0, 6, 0.5 * w.b), q))));
      if (!fine) out.push("a walk that goes on to nowhere" + (process.env.WHERE ? ` ${(w.x + e * w.a * w.dx).toFixed(1)},${(w.z + e * w.a * w.dz).toFixed(1)}` : ""));
    }
  });
  // (One walk to a building of several parts is enough.)
  const parts = new Map<number, BlockSpec[]>();
  for (const b of s.blocks) parts.set(b.group ?? b.id, [...(parts.get(b.group ?? b.id) ?? []), b]);
  for (const list of parts.values()) {
    // (Small works open on their yard.)
    if (s.kind === "yard" && list.some((b) => lot.some((q) => overlap(wider(boxOfBlock(b), 0.05), q)))) continue;
    const reached = list.some((b) => beside(b, ["warehouse", "metalBuilding", "churchNave", "churchSteeple", "singleWide", "doubleWide"].includes(b.type) ? "any" : "front").some((q) => walks.some((w, k) => joined[k] && overlap(q, w))));
    if (!reached) out.push(`no walk to a building (${list[0]!.type})`);
  }
  return [...out, ...doorFaults(s)];
}
