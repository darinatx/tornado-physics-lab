/** Checks of a site as someone sees it who drives or walks there (Spec 24, TOWN-54, TOWN-55): no lane that runs out into the lawn, a walk to every door. */
import { blockToWorld } from "../../src/core/blocks/layout";
import type { BlockSpec } from "../../src/core/blocks/types";
import type { LotPad, Site } from "../../src/sim/towns/sites";
import { boxOfBlock, boxOfPad, overlap } from "./lots";
import type { Box } from "./lots";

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
  const ways = s.ways.map((w) => ({ x: local(s, w.x, w.z)[0], half: w.half }));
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
        if (far < DEEP || (nz < 0 && ways.some((w) => Math.abs(w.x - x) < w.half + 1))) continue;
        out.push(`a lane runs out into the lawn at ${x.toFixed(0)}, ${((mb + 0.5) * g.step).toFixed(0)}`);
      }
  }
  return out;
}

/** The strip along a building's front, or along any of its walls. */
const beside = (b: BlockSpec, face: "front" | "any"): Box[] => {
  const strip = (lx: number, lz: number, a: number, c: number): Box => {
    const p = blockToWorld(b, lx, 0, lz);
    return { ...boxOfBlock(b), x: p.x, z: p.z, a, b: c };
  };
  const front = strip(0, -b.depth / 2 - 0.1, 0.45 * b.width, 0.1);
  return face === "front" ? [front] : [front, strip(0, b.depth / 2 + 0.1, 0.45 * b.width, 0.1), strip(-b.width / 2 - 0.1, 0, 0.1, 0.45 * b.depth), strip(b.width / 2 + 0.1, 0, 0.1, 0.45 * b.depth)];
};
/** Buildings no walk leads to from where one parks, and walks that end in the grass. */
export function walkFaults(s: Site): string[] {
  const out: string[] = [];
  const walks = s.pads.filter((p) => p.walk).map(boxOfPad);
  const lot = s.pads.filter((p) => (p.kind === "asphalt" || p.kind === "concrete") && !p.walk).map(boxOfPad);
  const walls = s.blocks.map(boxOfBlock);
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
    // Each end is at a lot, a wall or another walk: straight on, or beside its last meter.
    if (w.a <= 1.5 * w.b) return;
    const things = [...walks.filter((_, m) => m !== k), ...lot, ...walls];
    for (const e of [1, -1]) {
      const near = (along: number, over: number, a: number, b: number): Box => ({ ...w, x: w.x + e * along * w.dx + over * w.dz, z: w.z + e * along * w.dz - over * w.dx, a, b });
      const by = [near(w.a + 0.1, 0, 0.1, 0.8 * w.b), near(w.a - 0.75, w.b + 0.1, 0.75, 0.1), near(w.a - 0.75, -w.b - 0.1, 0.75, 0.1)];
      if (!by.some((t) => things.some((q) => overlap(t, q)))) out.push("a walk that ends in the grass");
    }
  });
  // (One walk to a building of several parts is enough.)
  const parts = new Map<number, BlockSpec[]>();
  for (const b of s.blocks) parts.set(b.group ?? b.id, [...(parts.get(b.group ?? b.id) ?? []), b]);
  for (const list of parts.values()) {
    // (Small works open on their yard.)
    if (s.kind === "yard" && list.some((b) => lot.some((q) => overlap(wider(boxOfBlock(b), 0.05), q)))) continue;
    const reached = list.some((b) => beside(b, ["warehouse", "metalBuilding", "churchNave", "churchSteeple"].includes(b.type) ? "any" : "front").some((q) => walks.some((w, k) => joined[k] && overlap(q, w))));
    if (!reached) out.push(`no walk to a building (${list[0]!.type})`);
  }
  return out;
}
