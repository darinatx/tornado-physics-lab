/**
 * The roads of a whole generated town in the ground material (Spec 24, Slice C; Spec 06 REND-49): each tile's lookup lists in rows of one texture,
 * found by a table of the tiles, and the shader that reads them. Exact near by; from afar the paved share of each lookup cell, then of the tile.
 */
import * as THREE from "three";
import { TOWN_VIEW } from "../config/render";
import { ROAD_CLASSES, ROADS } from "../config/roads";
import { TILE } from "../config/towns";
import { DRIVE, KIND, PIECE, roadShare } from "../core/terrain/roads";
import type { RoadNet } from "../core/terrain/roads";
import type { TileGrid } from "./tileField";
import { ROAD_IN } from "./roads";
import { STREET_COLOR } from "./streets";
import type { SendTexels } from "./uploads";

const ROW = 1024;
/** Texels a tile has in the table. */
const T = 3;

/** One tile's roads as the shader reads them, places counted from the tile's first corner. */
export interface TileRoads {
  /** Its lookup cells (first entry, pieces, drives, paved share), its pieces (three each), drives (two each) and entries (four in one), in whole rows. */
  texels: Float32Array;
  /** For the table: cells from west to east and north to south, the tile's paved share; the lookup's first corner (m); where the pieces, the drives and the entries begin. */
  nx: number;
  nz: number;
  share: number;
  x: number;
  z: number;
  pieces: number;
  drives: number;
  list: number;
}

/** `net` in the coordinates it has, for the tile that begins at (x0, z0) there. */
export function tileRoads(net: RoadNet, x0: number, z0: number): TileRoads {
  const count = net.nx * net.nz;
  const [np, nd] = [net.pieces.length / PIECE, net.drives.length / DRIVE];
  const [pieces, drives] = [count, count + (np * PIECE) / 4];
  const list = drives + (nd * DRIVE) / 4;
  const out = new Float32Array(4 * ROW * Math.ceil((list + Math.ceil(net.list.length / 4)) / ROW));
  const cell = ROADS.cell;
  const share = roadShare(net, { cell, originX: net.x0 + cell / 2, originZ: net.z0 + cell / 2, nx: net.nx, nz: net.nz }, TOWN_VIEW.shareStep);
  let [sum, cells] = [0, 0];
  for (let k = 0; k < count; k++) {
    out.set([net.cells[3 * k]!, net.cells[3 * k + 1]!, net.cells[3 * k + 2]!, share[k]!], 4 * k);
    const [x, z] = [net.x0 + ((k % net.nx) + 0.5) * cell - x0, net.z0 + (Math.floor(k / net.nx) + 0.5) * cell - z0];
    if (x < 0 || z < 0 || x > TILE || z > TILE) continue;
    sum += share[k]!;
    cells++;
  }
  const curbs = Object.values(ROAD_CLASSES).map((c) => (c.curb ? 1 : 0));
  out.set(net.pieces, 4 * pieces);
  for (let q = 0; q < np * PIECE; q += PIECE) {
    const o = 4 * pieces + q;
    out[o + 1] = curbs[net.pieces[q + 1]!]!;
    // (A line's two ends; an arc's or a corner's middle, and its direction as it is.)
    for (const k of net.pieces[q] === KIND.line ? [4, 6] : [4]) {
      out[o + k] = net.pieces[q + k]! - x0;
      out[o + k + 1] = net.pieces[q + k + 1]! - z0;
    }
  }
  out.set(net.drives, 4 * drives);
  for (let q = 0; q < nd * DRIVE; q += DRIVE) {
    out[4 * drives + q] = net.drives[q]! - x0;
    out[4 * drives + q + 1] = net.drives[q + 1]! - z0;
  }
  out.set(net.list, 4 * list);
  return { texels: out, nx: net.nx, nz: net.nz, share: cells ? sum / cells : 0, x: net.x0 - x0, z: net.z0 - z0, pieces, drives, list };
}

const f = (v: number) => v.toFixed(4);
const vec = (c: readonly number[]) => `vec3(${c.map(f).join(", ")})`;

export class TownRoads {
  readonly uniforms;
  private readonly table: THREE.DataTexture;
  private readonly rows: THREE.DataTexture;
  /** Rows not in use, as runs [from, to), in order. */
  private free: [number, number][];
  private readonly held = new Map<number, [number, number]>();
  private readonly grounds = new Map<number, [number, number]>();

  constructor(
    private readonly grid: TileGrid,
    private readonly send: SendTexels,
  ) {
    const { n } = grid;
    const most = Math.min(TOWN_VIEW.rows, 6 * n * n);
    this.free = [[0, most]];
    const make = (data: Float32Array | null, w: number, h: number) => {
      const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
      t.minFilter = t.magFilter = THREE.NearestFilter;
      t.needsUpdate = true;
      return t;
    };
    const table = new Float32Array(4 * T * n * n);
    for (let k = 0; k < n * n; k++) table[4 * T * k] = -1;
    this.table = make(table, T * n, n);
    this.rows = make(null, ROW, most);
    // (Its rows come one tile at a time.)
    this.rows.source.dataReady = false;
    this.uniforms = { tileTable: { value: this.table }, tileRows: { value: this.rows }, tileGrid: { value: new THREE.Vector3(grid.x0, grid.z0, n) } };
  }

  /** Rows in use (tests, statistics). */
  get used(): number {
    return [...this.held.values()].reduce((s, [a, b]) => s + b - a, 0);
  }

  put(i: number, j: number, r: TileRoads): void {
    this.drop(i, j);
    const need = r.texels.length / (4 * ROW);
    const k = this.free.findIndex(([a, b]) => b - a >= need);
    const key = i + j * this.grid.n;
    // (No room: its paved share does. No road: neither.)
    if (k < 0 || !need) return this.entry(key, [-1, 0, 0, r.share, 0, 0, 0, 0, 0, 0, ...this.groundOf(key)]);
    const run = this.free[k]!;
    const from = run[0];
    run[0] += need;
    if (run[0] === run[1]) this.free.splice(k, 1);
    this.held.set(key, [from, from + need]);
    this.send(this.rows, 0, from, ROW, need, r.texels);
    this.entry(key, [from, r.nx, r.nz, r.share, r.x, r.z, r.pieces, r.drives, r.list, 1, ...this.groundOf(key)]);
  }
  /** Whether the ground's colors of a tile are there: to 4 m, and to 17 m (groundLook.ts). */
  ground(i: number, j: number, near: boolean | null, far: boolean | null = null): void {
    const key = i + j * this.grid.n;
    const was = this.groundOf(key);
    this.grounds.set(key, [near === null ? was[0] : Number(near), far === null ? was[1] : Number(far)]);
    const { data } = this.table.image as unknown as { data: Float32Array };
    this.entry(key, [...data.subarray(4 * T * key, 4 * T * key + 10), ...this.groundOf(key)]);
  }
  private groundOf(key: number): [number, number] {
    return this.grounds.get(key) ?? [0, 0];
  }
  drop(i: number, j: number): void {
    const key = i + j * this.grid.n;
    const run = this.held.get(key);
    if (!run) return;
    this.held.delete(key);
    const at = this.free.findIndex(([a]) => a > run[0]);
    this.free.splice(at < 0 ? this.free.length : at, 0, run);
    this.free = this.free.reduce<[number, number][]>((l, r) => {
      const last = l.at(-1);
      if (last && last[1] === r[0]) last[1] = r[1];
      else l.push(r);
      return l;
    }, []);
    const { data } = this.table.image as unknown as { data: Float32Array };
    this.entry(key, [-1, 0, 0, data[4 * T * key + 3]!, 0, 0, 0, 0, 0, 1, ...this.groundOf(key)]);
  }
  private entry(key: number, v: number[]): void {
    const { data } = this.table.image as unknown as { data: Float32Array };
    data.set(v, 4 * T * key);
    const { n } = this.grid;
    this.send(this.table, T * (key % n), Math.floor(key / n), T, 1, Float32Array.from(v));
  }
  /** After a lost graphics context: the tiles come again. */
  forget(): void {
    this.grounds.clear();
    for (const key of [...this.held.keys()]) this.drop(key % this.grid.n, Math.floor(key / this.grid.n));
    this.table.needsUpdate = this.rows.needsUpdate = true;
  }
  dispose(): void {
    this.table.dispose();
    this.rows.dispose();
  }

  /** `tileSurface(w, foot, lawn)`: as `roadSurface`, for the whole town; `lawn`: whether the place is built up, for tiles not laid out. After
   *  StreetLayer.glslHead, whose paint it uses. */
  static readonly glslHead = `
uniform sampler2D tileTable;
uniform sampler2D tileRows;
uniform vec3 tileGrid;
/** The tile's first row, and where its pieces, drives and entries begin. */
ivec4 tileIs;
vec4 tileTexel(int k) { return texelFetch(tileRows, ivec2(k & ${ROW - 1}, tileIs.x + (k >> 10)), 0); }
vec4 roadPiece(int q, int k) { return tileTexel(tileIs.y + ${PIECE / 4} * q + k); }
vec4 roadDrive(int q, int k) { return tileTexel(tileIs.z + ${DRIVE / 4} * q + k); }
int roadEntry(int k) { return int(tileTexel(tileIs.w + (k >> 2))[k & 3] + 0.5); }
${ROAD_IN}
vec4 tileSurface(vec2 w, mat2 foot, float lawn) {
  vec2 ij = floor((w - tileGrid.xy) / ${f(TILE)});
  if (ij.x < 0.0 || ij.y < 0.0 || ij.x >= tileGrid.z || ij.y >= tileGrid.z) return vec4(0.0);
  vec4 a = texelFetch(tileTable, ivec2(${T} * int(ij.x), int(ij.y)), 0);
  const vec3 AFAR = mix(${vec(STREET_COLOR.asphalt)}, ${vec(STREET_COLOR.concrete)}, 0.35);
  // The pixel's longest side, and how thin it is across that.
  vec2 px = abs(foot[0]) + abs(foot[1]);
  float p = max(px.x, px.y);
  float thin = abs(determinant(foot)) / max(max(length(foot[0]), length(foot[1])), 1e-6);
  if (a.x < 0.0) return vec4(AFAR, a.w > 0.0 ? a.w : 0.2 * lawn);
  vec4 b = texelFetch(tileTable, ivec2(${T} * int(ij.x) + 1, int(ij.y)), 0);
  tileIs = ivec4(int(a.x), int(b.z), int(b.w), int(texelFetch(tileTable, ivec2(${T} * int(ij.x) + 2, int(ij.y)), 0).x));
  vec2 rel = w - tileGrid.xy - ij * ${f(TILE)};
  vec2 c = (rel - b.xy) / ${f(ROADS.cell)};
  // The roads themselves as far as any can be told from the ground beside it; then the paved share of what isn't drawn.
  float afar = smoothstep(${f(TOWN_VIEW.roads[0])}, ${f(1.5 * TOWN_VIEW.roads[0])}, p);
  vec4 road = vec4(0.0);
  float drawn = 0.0;
  if (thin < ${f(TOWN_VIEW.roads[1])}) {
    vec2 at = floor(c);
    if (at.x >= 0.0 && at.y >= 0.0 && at.x < a.y && at.y < a.z) road = roadIn(rel, foot, tileTexel(int(at.x) + int(at.y) * int(a.y)), w, true, drawn);
  }
  if (afar <= 0.0) return road;
  float share = a.w;
  float whole = smoothstep(${f(TOWN_VIEW.roads[2])}, ${f(TOWN_VIEW.roads[3])}, p);
  if (whole < 1.0) {
    vec2 o = clamp(c - 0.5, vec2(0.0), a.yz - 1.0001);
    ivec2 k = ivec2(o);
    // (Blended only the way the pixel is long: across a road that is drawn, its share would spill over its edge.)
    vec2 u = fract(o);
    u = mix(step(0.5, u), u, smoothstep(${f(TOWN_VIEW.roads[0])}, ${f(TOWN_VIEW.roads[1])}, px));
    ivec2 k1 = min(k + 1, ivec2(a.yz) - 1);
    int nx = int(a.y);
    share = mix(mix(mix(tileTexel(k.x + k.y * nx).w, tileTexel(k1.x + k.y * nx).w, u.x), mix(tileTexel(k.x + k1.y * nx).w, tileTexel(k1.x + k1.y * nx).w, u.x), u.y), share, whole);
  }
  float cover = 1.0 - (1.0 - road.a) * (1.0 - afar * max(share - drawn, 0.0));
  return vec4(mix(AFAR, road.rgb, road.a / max(cover, 1e-4)), cover);
}`;
}
