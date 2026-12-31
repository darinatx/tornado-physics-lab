/** Draws a generated town's map (Spec 24, Slice F: the map) from what its thread sent: the town, and over it the tornado's path. */
import { MAP_COLORS as C, MAP_LAND, MAP_ROADS, TOWN_MAP as M } from "../../config/townMap";
import type { MapLand } from "../../config/townMap";
import { TILE, USE } from "../../config/towns";
import type { MapRoad, TileMapData, TownMapData } from "../../sim/towns/mapData";
import { blockBox, downtownBlocks, landAt } from "./land";
import type { Station } from "./path";
import { toPage, toTown } from "./view";
import type { Box, MapView, Size } from "./view";

type G = CanvasRenderingContext2D;
const FONT = "system-ui, -apple-system, sans-serif";
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)) as [number, number, number];
const KIND_OF = new Map<number, MapLand>(Object.entries(MAP_LAND).flatMap(([k, v]) => v.uses.map((u) => [u, k as MapLand] as const)));
/** Which kind of land the map shows at a place. */
export function landKind(t: TownMapData, x: number, z: number): MapLand {
  return KIND_OF.get(landAt(t, x, z))!;
}
const ORDER: readonly MapRoad[] = ["country", "collector", "arterial", "ramp", "highway", "divided", "freeway"];
const PAINT: Record<MapRoad, string> = { country: C.country, collector: C.arterial, arterial: C.arterial, ramp: C.highway, highway: C.highway, divided: C.freeway, freeway: C.freeway, street: C.street };

const trace = (p: Path2D, l: Float32Array) => {
  p.moveTo(l[0]!, l[1]!);
  for (let k = 2; k < l.length; k += 2) p.lineTo(l[k]!, l[k + 1]!);
};
const boxes = (l: Float32Array): Path2D => {
  const p = new Path2D();
  for (let k = 0; k < l.length; k += 6) {
    const [x, z, w, d, yaw] = [l[k]!, l[k + 1]!, l[k + 2]! / 2, l[k + 3]! / 2, l[k + 4]!];
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    // (As buildings stand in the world: x' = c·u + s·v, z' = −s·u + c·v.)
    const at = (u: number, v: number): [number, number] => [x + c * u + s * v, z - s * u + c * v];
    p.moveTo(...at(-w, -d));
    p.lineTo(...at(w, -d));
    p.lineTo(...at(w, d));
    p.lineTo(...at(-w, d));
    p.closePath();
  }
  return p;
};

interface TileInk {
  streets: Path2D;
  homes: Path2D;
  blocks: Path2D;
  lots: Path2D;
}
/** What is said beside a downtown, and where. */
interface Sign {
  x: number;
  y: number;
  w: number;
  h: number;
  toX: number;
  toY: number;
  name: string;
  info: string;
}
export interface PathInk {
  /** What is still ahead of the storm, or all of it. */
  ahead: readonly Station[];
  /** Where a storm that runs has been. */
  trail: readonly { x: number; z: number }[];
  start: { x: number; z: number };
  end: { x: number; z: number };
  /** The storm where it is now, and the radius of its core (m). */
  storm: { x: number; z: number; r: number } | null;
  held: "path" | "start" | "end" | null;
}

export class MapPainter {
  private readonly land: HTMLCanvasElement;
  private readonly roads = new Map<MapRoad, Path2D>();
  private readonly tiles = new Map<number, TileInk>();
  /** Where the picture has words already (px). */
  private words: { x: number; y: number; w: number; h: number }[] = [];
  /** The land the map has by blocks, in its colors. */
  private readonly old = { downtown: new Path2D(), shops: new Path2D() };
  /** The outline of each downtown and the box round it. */
  private readonly downtowns: { line: Path2D; box: Box; name: string; info: string }[] = [];

  constructor(readonly t: TownMapData) {
    const { n } = t;
    this.land = document.createElement("canvas");
    this.land.width = this.land.height = n;
    const g = this.land.getContext("2d")!;
    const im = g.createImageData(n, n);
    const fields = C.fields.map(rgb);
    const q = Math.max(1, Math.round(TILE / t.c));
    const roomy = rgb(C.roomy);
    for (let k = 0; k < n * n; k++) {
      const use = t.use[k]!;
      const [i, j] = [Math.floor((k % n) / q), Math.floor(Math.floor(k / n) / q)];
      const c = use === USE.none ? fields[((i * 7 + j * 13) ^ (i * j)) & 3]! : use === USE.roomy ? roomy : rgb(MAP_LAND[KIND_OF.get(use)!].color);
      im.data.set([...c, 255], 4 * k);
    }
    g.putImageData(im, 0, 0);
    for (const r of t.roads) {
      let p = this.roads.get(r.kind);
      if (!p) this.roads.set(r.kind, (p = new Path2D()));
      trace(p, r.line);
    }
    for (let k = 0; k < t.old.blocks.length; k += 3) {
      const b = blockBox(t, t.old.blocks[k]!, t.old.blocks[k + 1]!);
      this.old[t.old.blocks[k + 2] ? "downtown" : "shops"].rect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    }
    this.findDowntowns();
  }

  private findDowntowns(): void {
    const { t } = this;
    const all = new Map(downtownBlocks(t).map(([u, v]) => [`${u},${v}`, [u, v] as const]));
    const seen = new Set<string>();
    for (const first of all.keys()) {
      if (seen.has(first)) continue;
      const part = [first];
      seen.add(first);
      const line = new Path2D();
      const box = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
      for (let e = 0; e < part.length; e++) {
        const [u, v] = all.get(part[e]!)!;
        const b = blockBox(t, u, v);
        Object.assign(box, { x0: Math.min(box.x0, b.x0), z0: Math.min(box.z0, b.z0), x1: Math.max(box.x1, b.x1), z1: Math.max(box.z1, b.z1) });
        for (const [o, xa, za, xb, zb] of [[`${u - 1},${v}`, b.x0, b.z0, b.x0, b.z1], [`${u + 1},${v}`, b.x1, b.z0, b.x1, b.z1], [`${u},${v - 1}`, b.x0, b.z0, b.x1, b.z0], [`${u},${v + 1}`, b.x0, b.z1, b.x1, b.z1]] as const)
          if (!all.has(o)) {
            line.moveTo(xa, za);
            line.lineTo(xb, zb);
          } else if (!seen.has(o)) {
            seen.add(o);
            part.push(o);
          }
      }
      const highs: number[] = [];
      for (let k = 0; k < t.highs.length; k += 5) if (t.highs[k]! > box.x0 && t.highs[k]! < box.x1 && t.highs[k + 1]! > box.z0 && t.highs[k + 1]! < box.z1) highs.push(t.highs[k + 4]!);
      const main = t.centers.filter((c) => c.main);
      const name = main.length > 1 ? `Downtown ${main.reduce((a, c) => (Math.hypot(c.x - box.x0, c.z - box.z0) < Math.hypot(a.x - box.x0, a.z - box.z0) ? c : a)).name}` : "Downtown";
      this.downtowns.push({ line, box, name, info: highs.length ? `${highs.length} high-rises, up to ${Math.max(...highs)} stories` : "" });
    }
  }

  /** A tile seen from close by has come. */
  give(key: number, d: TileMapData): void {
    const streets = new Path2D();
    for (const s of d.streets) trace(streets, s.line);
    const lots = new Path2D();
    for (let k = 0; k < d.lots.length; k += 5) {
      const [ax, az, bx, bz, h] = d.lots.subarray(k, k + 5) as unknown as [number, number, number, number, number];
      const L = Math.hypot(bx - ax, bz - az) || 1;
      const [ox, oz] = [(-(bz - az) / L) * h, ((bx - ax) / L) * h];
      lots.moveTo(ax + ox, az + oz);
      lots.lineTo(bx + ox, bz + oz);
      lots.lineTo(bx - ox, bz - oz);
      lots.lineTo(ax - ox, az - oz);
      lots.closePath();
    }
    this.tiles.set(key, { streets, homes: boxes(d.homes), blocks: boxes(d.blocks), lots });
    if (this.tiles.size > M.keep) this.tiles.delete(this.tiles.keys().next().value!);
  }
  has(key: number): boolean {
    return this.tiles.has(key);
  }
  /** The tiles in the picture that are worth their streets at this scale, the nearest to its middle first. */
  wanted(v: MapView, o: Size): { i: number; j: number; key: number }[] {
    if (v.s < M.streets) return [];
    const N = Math.round((this.t.n * this.t.c) / TILE);
    const [a, b] = [toTown(v, o, 0, 0), toTown(v, o, o.w, o.h)];
    const at = (p: number, from: number) => Math.min(N - 1, Math.max(0, Math.floor((p - from) / TILE)));
    const out: { i: number; j: number; key: number; d: number }[] = [];
    for (let j = at(a.z, this.t.z0); j <= at(b.z, this.t.z0); j++) for (let i = at(a.x, this.t.x0); i <= at(b.x, this.t.x0); i++) out.push({ i, j, key: j * N + i, d: Math.hypot(this.t.x0 + (i + 0.5) * TILE - v.x, this.t.z0 + (j + 0.5) * TILE - v.z) });
    return out.sort((p, q) => p.d - q.d);
  }

  /** The town: its land, roads and, close up, what stands there. */
  town(g: G, v: MapView, o: Size, dpr: number): void {
    const { t } = this;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.fields[1];
    g.fillRect(0, 0, o.w, o.h);
    // (Only the pieces in the picture: drawn whole, a city would be a picture of 100 000 px.)
    const [a, b] = [toTown(v, o, 0, 0), toTown(v, o, o.w, o.h)];
    const cell = (p: number, from: number) => Math.min(t.n, Math.max(0, (p - from) / t.c));
    const [i0, j0, i1, j1] = [Math.floor(cell(a.x, t.x0)), Math.floor(cell(a.z, t.z0)), Math.ceil(cell(b.x, t.x0)), Math.ceil(cell(b.z, t.z0))];
    if (i1 > i0 && j1 > j0) {
      const p = toPage(v, o, { x: t.x0 + i0 * t.c, z: t.z0 + j0 * t.c });
      g.imageSmoothingEnabled = false;
      g.drawImage(this.land, i0, j0, i1 - i0, j1 - j0, p.x, p.y, (i1 - i0) * t.c * v.s, (j1 - j0) * t.c * v.s);
    }
    const k = dpr * v.s;
    g.setTransform(k, 0, 0, k, dpr * (o.w / 2 - v.x * v.s), dpr * (o.h / 2 - v.z * v.s));
    g.lineJoin = "round";
    g.lineCap = "butt";
    for (const kind of ["shops", "downtown"] as const) {
      // (With a hair round each, so that no seam shows between two.)
      g.fillStyle = g.strokeStyle = MAP_LAND[kind].color;
      g.lineWidth = 0.8 / v.s;
      g.fill(this.old[kind]);
      g.stroke(this.old[kind]);
    }
    const near = this.wanted(v, o).flatMap((w) => this.tiles.get(w.key) ?? []);
    const S = MAP_ROADS.street;
    g.fillStyle = C.lot;
    for (const q of near) g.fill(q.lots);
    const w = Math.max(S.wide, S.least / v.s);
    if (v.s > 0.3) {
      g.strokeStyle = C.country;
      g.lineWidth = w + 1.6 / v.s;
      for (const q of near) g.stroke(q.streets);
    }
    g.strokeStyle = C.street;
    g.lineWidth = w;
    for (const q of near) g.stroke(q.streets);
    if (v.s >= M.homes) {
      g.fillStyle = C.home;
      for (const q of near) g.fill(q.homes);
    }
    g.fillStyle = C.block;
    for (const q of near) g.fill(q.blocks);
    for (const kind of ORDER) {
      const [p, R] = [this.roads.get(kind), MAP_ROADS[kind]];
      if (!p || v.s < R.from) continue;
      const wide = Math.max(R.wide, R.least / v.s);
      if (kind === "arterial" || kind === "collector" || kind === "freeway" || kind === "divided") {
        g.strokeStyle = kind === "arterial" || kind === "collector" ? C.casing : C.paper;
        g.lineWidth = wide + 1.4 / v.s;
        g.stroke(p);
      }
      g.strokeStyle = PAINT[kind];
      g.lineWidth = wide;
      g.stroke(p);
    }
    for (const d of this.downtowns) {
      g.lineCap = "square";
      for (const [c, px] of [[C.paper, 6], [MAP_LAND.downtown.color, 2.6]] as const) {
        g.strokeStyle = c;
        g.lineWidth = px / v.s;
        g.stroke(d.line);
      }
    }
    this.highRises(g, v);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.labels(g, v, o);
  }

  private highRises(g: G, v: MapView): void {
    const l = this.t.highs;
    const least = 3.2 / v.s;
    g.fillStyle = C.high;
    for (let k = 0; k < l.length; k += 5) {
      const [w, d] = [Math.max(least, l[k + 2]!), Math.max(least, l[k + 3]!)];
      g.fillRect(l[k]! - w / 2, l[k + 1]! - d / 2, w, d);
    }
    if (v.s < M.stories) return;
    // (Close up each says its stories, on it once it has room for that, else beside it.)
    g.textBaseline = "middle";
    for (let k = 0; k < l.length; k += 5) {
      const inside = l[k + 2]! * v.s > 17;
      g.font = `700 ${11 / v.s}px ${FONT}`;
      g.textAlign = inside ? "center" : "left";
      const at = [String(l[k + 4]!), l[k]! + (inside ? 0 : Math.max(least, l[k + 2]!) / 2 + 3 / v.s), l[k + 1]!] as const;
      if (!inside) {
        g.lineJoin = "round";
        g.lineWidth = 4 / v.s;
        g.strokeStyle = MAP_LAND.downtown.color;
        g.strokeText(...at);
      }
      g.fillStyle = inside ? C.ink : C.paper;
      g.fillText(...at);
    }
  }

  private halo(g: G, text: string, x: number, y: number, color: string): void {
    g.lineJoin = "round";
    g.lineWidth = 3.5;
    g.strokeStyle = "rgba(255,255,255,0.92)";
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  }
  private labels(g: G, v: MapView, o: Size): void {
    const { t } = this;
    const taken = (this.words = []) as MapPainter["words"];
    const free = (x: number, y: number, w: number, h: number): boolean => {
      if (x - w / 2 < 2 || x + w / 2 > o.w - 2 || y - h / 2 < 2 || y + h / 2 > o.h - 2 || taken.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 + 4 && Math.abs(q.y - y) < (q.h + h) / 2 + 4)) return false;
      taken.push({ x, y, w, h });
      return true;
    };
    g.textAlign = "center";
    g.textBaseline = "middle";
    // Highways' signs, where most of the line round them is in the picture.
    g.font = `700 11px ${FONT}`;
    const said = new Map<string, number>();
    for (const r of t.roads) {
      if (!r.name) continue;
      const text = r.name.replace("Interstate ", "I-").replace("US Highway ", "US ");
      const pts: { x: number; y: number }[] = [];
      for (let k = 0; k + 3 < r.line.length; k += 2) {
        const [p, q] = [toPage(v, o, { x: r.line[k]!, z: r.line[k + 1]! }), toPage(v, o, { x: r.line[k + 2]!, z: r.line[k + 3]! })];
        const L = Math.hypot(q.x - p.x, q.y - p.y);
        for (let e = 0; e < Math.min(200, Math.ceil(L / 30)); e++) {
          const u = (e + 0.5) / Math.ceil(L / 30);
          const at = { x: p.x + u * (q.x - p.x), y: p.y + u * (q.y - p.y) };
          if (at.x > 24 && at.x < o.w - 24 && at.y > 16 && at.y < o.h - 16) pts.push(at);
        }
      }
      if (!pts.length || (said.get(text) ?? 0) > 1) continue;
      const w = g.measureText(text).width + 10;
      const at = [0.22, 0.8, 0.1, 0.62].map((u) => pts[Math.floor(u * pts.length)]!).find((p) => free(p.x, p.y, w, 16));
      if (!at) continue;
      said.set(text, (said.get(text) ?? 0) + 1);
      g.beginPath();
      g.roundRect(at.x - w / 2, at.y - 8, w, 16, 4);
      g.fillStyle = r.kind === "highway" ? C.highway : C.freeway;
      g.fill();
      g.lineWidth = 1.2;
      g.strokeStyle = C.paper;
      g.stroke();
      g.fillStyle = C.paper;
      g.fillText(text, at.x, at.y + 0.5);
    }
    // The towns that a metro has grown over.
    g.font = `600 12px ${FONT}`;
    for (const c of t.centers) {
      if (c.main || !c.name) continue;
      const p = toPage(v, o, c);
      if (free(p.x, p.y, g.measureText(c.name).width + 6, 16)) this.halo(g, c.name, p.x, p.y, C.ink);
    }
  }

  /** The signs of its downtowns: beside them, in the picture, clear of the path. */
  private signs(g: G, v: MapView, o: Size, path: PathInk): Sign[] {
    const out: Sign[] = [];
    const line = [...path.trail, ...path.ahead].map((p) => toPage(v, o, p));
    for (const d of this.downtowns) {
      const [a, b] = [toPage(v, o, { x: d.box.x0, z: d.box.z0 }), toPage(v, o, { x: d.box.x1, z: d.box.z1 })];
      if (b.x < 0 || a.x > o.w || b.y < 0 || a.y > o.h || b.x - a.x > o.w * 0.7) continue;
      g.font = `700 13px ${FONT}`;
      let w = g.measureText(d.name).width;
      g.font = `500 11.5px ${FONT}`;
      w = Math.max(w, d.info ? g.measureText(d.info).width : 0) + 18;
      const h = d.info ? 38 : 24;
      const [cx, cy] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      let best: { bad: number; x: number; y: number } | null = null;
      for (const far of [18, 44, 80])
        for (const [u, q] of [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
          const [x, y] = [cx + u * ((b.x - a.x) / 2 + w / 2 + (q ? far * 0.4 : far)), cy + q * ((b.y - a.y) / 2 + h / 2 + far)];
          let bad = far / 100;
          if (x - w / 2 < 6 || x + w / 2 > o.w - 6 || y - h / 2 < 6 || y + h / 2 > o.h - 6) bad += 9;
          for (const s of this.words) if (Math.abs(s.x - x) < (s.w + w) / 2 + 3 && Math.abs(s.y - y) < (s.h + h) / 2 + 3) bad += 1.5;
          for (const s of out) if (Math.abs(s.x - x) < (s.w + w) / 2 + 6 && Math.abs(s.y - y) < (s.h + h) / 2 + 6) bad += 8;
          for (let k = 1; k < line.length; k++) {
            const [p, r] = [line[k - 1]!, line[k]!];
            const n = Math.ceil(Math.hypot(r.x - p.x, r.y - p.y) / 6);
            let hit = false;
            for (let e = 0; e <= n && !hit; e++) hit = Math.abs(p.x + (e / Math.max(1, n)) * (r.x - p.x) - x) < w / 2 + 12 && Math.abs(p.y + (e / Math.max(1, n)) * (r.y - p.y) - y) < h / 2 + 12;
            if (hit) {
              bad += 4;
              break;
            }
          }
          if (!best || bad < best.bad) best = { bad, x, y };
        }
      const { x, y } = best!;
      out.push({ x, y, w, h, toX: Math.min(b.x, Math.max(a.x, x)), toY: Math.min(b.y, Math.max(a.y, y)), name: d.name, info: d.info });
    }
    return out;
  }

  /** The tornado's path, the storm on it and the signs. */
  path(g: G, v: MapView, o: Size, dpr: number, p: PathInk | null): void {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, o.w, o.h);
    if (!p) return;
    const at = (q: { x: number; z: number }) => toPage(v, o, q);
    const run = (l: readonly { x: number; z: number }[]): void => {
      g.beginPath();
      l.forEach((q, k) => {
        const { x, y } = at(q);
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
    };
    g.lineJoin = g.lineCap = "round";
    if (p.ahead.length > 1) {
      // The damage's width.
      run([...p.ahead.map((s) => s.left), ...[...p.ahead].reverse().map((s) => s.right)]);
      g.closePath();
      g.fillStyle = p.held === "path" ? C.damageHeld : C.damage;
      g.fill();
      g.lineWidth = 2.6;
      g.strokeStyle = "rgba(255,255,255,0.9)";
      g.stroke();
      g.lineWidth = 1.1;
      g.strokeStyle = C.ink;
      g.stroke();
    }
    for (const [c, w] of [[C.paper, 6], [C.ink, 3]] as const) {
      g.strokeStyle = c;
      g.lineWidth = p.held === "path" ? w + 1.5 : w;
      if (p.trail.length > 1) {
        run(p.trail);
        g.stroke();
      }
      if (c === C.ink && p.storm) g.setLineDash([7, 6]);
      run(p.ahead);
      g.stroke();
      g.setLineDash([]);
    }
    for (const s of this.signs(g, v, o, p)) {
      const ink = MAP_LAND.downtown.color;
      for (const [c, w] of [[C.paper, 5], [ink, 2.2]] as const) {
        g.beginPath();
        g.moveTo(s.x, s.y);
        g.lineTo(s.toX, s.toY);
        g.strokeStyle = c;
        g.lineWidth = w;
        g.stroke();
      }
      g.beginPath();
      g.roundRect(s.x - s.w / 2, s.y - s.h / 2, s.w, s.h, 6);
      g.fillStyle = ink;
      g.fill();
      g.lineWidth = 1.6;
      g.strokeStyle = C.paper;
      g.stroke();
      g.fillStyle = C.paper;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `700 13px ${FONT}`;
      g.fillText(s.name, s.x, s.info ? s.y - 8 : s.y);
      g.font = `500 11.5px ${FONT}`;
      if (s.info) g.fillText(s.info, s.x, s.y + 9);
    }
    // Its ends: a ring where it starts, an arrow's head where it goes out.
    const [a, b] = [at(p.start), at(p.end)];
    const back = p.ahead.length > 1 ? at(p.ahead[Math.max(0, p.ahead.length - 6)]!) : a;
    const turn = Math.atan2(b.y - back.y, b.x - back.x);
    const big = (part: "start" | "end") => (p.held === part ? 1.35 : 1);
    g.beginPath();
    g.arc(a.x, a.y, 7.5 * big("start"), 0, 7);
    g.fillStyle = C.paper;
    g.fill();
    g.lineWidth = 3.4;
    g.strokeStyle = C.ink;
    g.stroke();
    g.save();
    g.translate(b.x, b.y);
    g.rotate(turn);
    g.scale(big("end"), big("end"));
    g.beginPath();
    g.moveTo(12, 0);
    g.lineTo(-7, -9.5);
    g.lineTo(-7, 9.5);
    g.closePath();
    g.lineWidth = 4;
    g.strokeStyle = C.paper;
    g.stroke();
    g.fillStyle = C.ink;
    g.fill();
    g.restore();
    if (p.storm) {
      const c = at(p.storm);
      g.beginPath();
      g.arc(c.x, c.y, Math.max(7, p.storm.r * v.s), 0, 7);
      g.fillStyle = "rgba(224,50,43,0.35)";
      g.fill();
      g.lineWidth = 5;
      g.strokeStyle = C.paper;
      g.stroke();
      g.lineWidth = 3;
      g.strokeStyle = C.storm;
      g.stroke();
      g.beginPath();
      g.arc(c.x, c.y, 2.4, 0, 7);
      g.fillStyle = C.storm;
      g.fill();
    }
  }
}
