/** Checks of a generated town's tiles (Spec 24), shared by the tests of single ages and of whole plans. */
import { STREETS } from "../../src/config/terrain";
import { TOWN_LOTS } from "../../src/config/towns";
import { VEHICLES } from "../../src/config/vehicles";
import { nearestOnPath, pathAt, pathEnd, pathStart, turnOf } from "../../src/core/terrain/paths";
import { DRIVE, onRoadDrive, roadDistance, roadWithin } from "../../src/core/terrain/roads";
import { parted, Places, slab } from "../../src/sim/towns/homes";
import type { Slab } from "../../src/sim/towns/homes";
import { fromSite, siteCorners } from "../../src/sim/towns/sites";
import { facesOf, other, roomIn, waysOut } from "../../src/sim/towns/streetGraph";
import type { StreetGraph } from "../../src/sim/towns/streetGraph";
import { wallDistance } from "../../src/sim/towns/tile";
import type { Tile } from "../../src/sim/towns/tile";

/** What is wrong with a tile's streets, in words: nothing, if all is well. */
export function faultsOf(g: StreetGraph, onRoad: (x: number, z: number) => boolean): string[] {
  const out: string[] = [];
  const at = (p: { x: number; z: number }) => `(${p.x.toFixed(0)}, ${p.z.toFixed(0)})`;
  for (const n of g.nodes) {
    if (n.road !== onRoad(n.x, n.z)) out.push(`main road ${at(n)}`);
    if (n.edges.length === 1 && !n.circle && !n.road) out.push(`stops short ${at(n)}`);
    if (n.circle && n.edges[0]!.len < 60) out.push(`short dead end ${at(n)}`);
    if (n.circle) for (const o of g.nodes) if (o !== n && o.circle && Math.hypot(o.x - n.x, o.z - n.z) < 45) out.push(`circles together ${at(n)}`);
    const ways = waysOut(n).map((l) => pathStart(l).h);
    ways.forEach((a, i) => ways.slice(0, i).forEach((b) => Math.abs(turnOf(a - b)) < 0.9 && out.push(`sharp corner ${at(n)}`)));
    for (const e of g.edges) if (e.a !== n && e.b !== n && nearestOnPath(e.path, n.x, n.z).d < 28) out.push(`a street just past another's end ${at(n)}`);
  }
  for (const e of g.edges) {
    for (const [n, p] of [[e.a, pathStart(e.path)], [e.b, pathEnd(e.path)]] as const) if (Math.hypot(n.x - p.x, n.z - p.z) > 0.61) out.push(`gap ${at(p)}`);
    for (let k = 1; k < e.path.length; k++) {
      const [p, q] = [pathEnd([e.path[k - 1]!]), pathStart([e.path[k]!])];
      if (Math.hypot(p.x - q.x, p.z - q.z) > 0.01 || Math.abs(turnOf(p.h - q.h)) > 0.02) out.push(`kink ${at(q)}`);
    }
    for (const p of e.path) if (Math.abs(p.k) > 1 / 12 && p.l > 0.5) out.push(`tight bend ${at(p)}`);
  }
  // From any street to a main road.
  const seen = new Set(g.nodes.filter((n) => n.road));
  for (const n of seen) for (const e of n.edges) seen.add(other(e, n));
  for (const n of g.nodes) if (!seen.has(n)) out.push(`island ${at(n)}`);
  return out;
}

/** What looks wrong without being cut off: streets side by side with no room for a home between, one that turns back along itself, blocks too narrow for homes. */
export function squeezes(g: StreetGraph, box: { x: number; z: number; size: number }): string[] {
  const out: string[] = [];
  const pts = g.edges.map((e) => Array.from({ length: Math.floor(e.len / 10) + 1 }, (_, k) => ({ ...pathAt(e.path, k * 10), s: k * 10 })));
  g.edges.forEach((e, a) =>
    g.edges.forEach((o, b) => {
      if (b > a) return;
      let run = 0;
      for (const q of pts[a]!) {
        const [c, n] = [Math.cos(q.h), Math.sin(q.h)];
        const beside = pts[b]!.some((r) => {
          if (e === o && Math.abs(r.s - q.s) < 90) return false;
          const [u, v] = [(r.x - q.x) * c + (r.z - q.z) * n, -(r.x - q.x) * n + (r.z - q.z) * c];
          return Math.abs(u) < 7 && Math.abs(v) < (e === o ? 43 : 35) && Math.abs(Math.sin(r.h - q.h)) < 0.3;
        });
        run = beside ? run + 1 : 0;
        if (run === 5) out.push(`side by side (${q.x.toFixed(0)}, ${q.z.toFixed(0)})`);
      }
    }),
  );
  for (const f of facesOf(g, box)) if (f.edges.length && !roomIn(f.outline, 18)) out.push(`narrow block (${f.outline[0]!.x.toFixed(0)}, ${f.outline[0]!.z.toFixed(0)})`);
  return out;
}

export const walls = (b: Tile["homes"][number]["spec"]): Slab => slab(b, -b.width / 2, b.width / 2, -b.depth / 2, b.depth / 2);
/** Each home's drive, and its walk (as far out as it runs, from the drive's middle to the door's far side). */
export const strips = (t: Tile): [Slab, Slab][] => {
  // (The strips of the lots and of playing fields come before them.)
  const first = [...t.sites, ...t.fields].reduce((n, s) => n + s.pads.length, 0);
  return t.homes.map((h, k) => {
    const [length, half, off, walk] = [4, 5, 6, 7].map((q) => t.net.drives[DRIVE * (first + k) + q]!) as [number, number, number, number];
    const d = h.drive;
    const box = (a: number, b: number, out: number): Slab => {
      const v = (a + b) / 2;
      return { x: d.x + (d.dx * out) / 2 + v * d.dz, z: d.z + (d.dz * out) / 2 - v * d.dx, c: Math.cos(h.spec.yaw), s: Math.sin(h.spec.yaw), w: Math.abs(b - a) / 2, d: out / 2 };
    };
    return [box(-half, half, length), box(0, off + Math.sign(off) * STREETS.walkHalf, walk || 2.4)];
  });
};


/** Throws where a home, drive, walk, lot, tree, pole or car of a tile lies on another, or on pavement that isn't its own. */
export function clashes(t: Tile, name: string): void {
  const n = t.net;
  const near = new Places<{ x: number; z: number; i: number; walls: Slab; strips: [Slab, Slab] }>(40);
  const strip = strips(t);
  const items = t.homes.map((h, i) => ({ x: h.x, z: h.z, i, walls: walls(h.spec), strips: strip[i]! }));
  for (const o of items) {
    near.every(o.x, o.z, 60, (q) => {
      if (!parted(o.walls, q.walls, TOWN_LOTS.apart - 0.01)) throw new Error(`${name}: homes ${q.i}, ${o.i} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`);
      if (o.strips.some((p) => !parted(p, q.walls, 0.5)) || q.strips.some((p) => !parted(p, o.walls, 0.5))) throw new Error(`${name}: a drive or walk and home ${q.i}, ${o.i} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`);
      if (o.strips.some((p) => q.strips.some((p2) => !parted(p, p2, 0.2)))) throw new Error(`${name}: drives or walks ${q.i}, ${o.i} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`);
      return true;
    });
    near.add(o);
    const b = t.homes[o.i]!.spec;
    const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
    for (const [u, v] of [[-0.5, 0.5], [0.5, 0.5], [0, 0.5], [-0.5, 0], [0.5, 0], [-0.5, -0.5], [0.5, -0.5]] as const) {
      const [x, z] = [b.x + u * b.width * c + v * b.depth * s, b.z - u * b.width * s + v * b.depth * c];
      if (roadDistance(n, x, z) < TOWN_LOTS.sideCurb - 0.05) throw new Error(`${name}: home ${o.i} by a curb`);
    }
    const l = b.lot!;
    if (l.x0 > -b.width / 2 || l.x1 < b.width / 2 || l.z1 < b.depth / 2) throw new Error(`${name}: home ${o.i} over its lot`);
  }
  for (const q of t.trees) if (roadWithin(n, q.x, q.z, q.dbh / 2) || !near.every(q.x, q.z, 20, (o) => wallDistance(t.homes[o.i]!.spec, q.x, q.z) > 1)) throw new Error(`${name}: tree ${q.id}`);
  for (const q of t.poles)
    for (const at of [q, ...(q.stay ? [q.stay] : [])]) if (roadWithin(n, at.x, at.z, 0.1) || !near.every(at.x, at.z, 20, (o) => wallDistance(t.homes[o.i]!.spec, at.x, at.z) > 0.5)) throw new Error(`${name}: pole ${q.id}`);
  // Other buildings' land: no home's walls, drive or walk reaches onto it, nor does a street, and nothing but their own cars stands on it.
  for (const s of t.sites) {
    const land = slab(s, -s.w / 2, s.w / 2, 0, s.d);
    for (const o of items) if (!parted(o.walls, land, 0.2) || o.strips.some((p) => !parted(p, land, 0.2))) throw new Error(`${name}: home ${o.i} on the land of a building (${s.kind}) at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`);
    for (const q of [...t.poles, ...t.poles.flatMap((o) => (o.stay ? [o.stay] : []))]) if (fromSite(s, q.x, q.z) < 0) throw new Error(`${name}: pole on the land of a building (${s.kind}) at (${q.x.toFixed(0)}, ${q.z.toFixed(0)})`);
    for (const e of t.graph.edges)
      for (let l = 0; l <= e.len; l += 4) {
        const q = pathAt(e.path, l);
        if (fromSite(s, q.x, q.z) < STREETS.half - 0.05) throw new Error(`${name}: street on the land of a building (${s.kind}) at (${q.x.toFixed(0)}, ${q.z.toFixed(0)})`);
      }
    for (const c of siteCorners(s)) if (!t.sites.every((o) => o === s || fromSite(o, c.x, c.z) > -0.01)) throw new Error(`${name}: two buildings' land on each other (${s.kind})`);
  }
  const cars = new Places<{ x: number; z: number; box: Slab; k: number }>(20);
  t.cars.forEach((v, k) => {
    const [c, s] = [Math.cos(v.yaw), Math.sin(v.yaw)];
    const box: Slab = { x: v.x, z: v.z, c, s, w: VEHICLES[v.kind].length / 2, d: VEHICLES[v.kind].width / 2 };
    cars.every(v.x, v.z, 12, (o) => {
      if (!parted(o.box, box, 0.2)) throw new Error(`${name}: cars ${o.k}, ${k}`);
      return true;
    });
    cars.add({ x: v.x, z: v.z, box, k });
    if (v.place === "garage") return;
    const onSite = t.sites.some((o) => fromSite(o, v.x, v.z) <= 0);
    if (!near.every(v.x, v.z, 25, (o) => parted(o.walls, box, 0.4))) throw new Error(`${name}: car ${k} in a home`);
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const [x, z] = [v.x + p * box.w * c + q * box.d * s, v.z - p * box.w * s + q * box.d * c];
      if (roadDistance(n, x, z) > 0.01 && !(v.place === "driveway" && onRoadDrive(n, x, z, 0.35)) && !(onSite && roadWithin(n, x, z, 0.02))) throw new Error(`${name}: car ${k} off the pavement`);
    }
  });
}
