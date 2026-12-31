/**
 * Roads as lines and arcs in the ground material (Spec 24, Spec 06 REND-49): the lookup's lists (src/core/terrain/roads.ts) as four small
 * textures, and the shader that works out each pixel from them with the same rules as `roadSurface`. Painted as the grid's streets are.
 */
import * as THREE from "three";
import { TOWN_VIEW } from "../config/render";
import { ROAD_CLASSES, ROADS } from "../config/roads";
import { PARKING, STREETS } from "../config/terrain";
import { CHALK, CLAY_IN, DRIVE, PIECE } from "../core/terrain/roads";
import type { RoadNet } from "../core/terrain/roads";
import { STREET_COLOR } from "./streets";

const f = (v: number) => v.toFixed(4);
const vec = (c: readonly number[]) => `vec3(${c.map(f).join(", ")})`;
/** A parking lot's asphalt: grayer than a street's, as in the mixed town (linear). */
const LOT_COLOR = STREET_COLOR.asphalt.map((v, k) => v + 0.18 * (STREET_COLOR.concrete[k]! - v));
/** Entries of the list, pieces and drives in a row of their textures: a large town has more pieces than a texture has rows. */
const ROW = 1024;
const PIECES = 256;
const DRIVES = 512;
const rows = (n: number, per: number, size: number) => new Float32Array(per * size * Math.max(1, Math.ceil(n / per)));

export interface RoadTexels {
  pieces: Float32Array;
  drives: Float32Array;
  cells: Float32Array;
  list: Float32Array;
}

/** The lists as the shader reads them: three texels a piece (its first with whether it has a curb in place of its class), two a drive,
 *  one a cell, and the entries one after the other. */
export function roadTexels(n: RoadNet): RoadTexels {
  const pieces = rows(n.pieces.length / PIECE, PIECES, PIECE);
  pieces.set(n.pieces);
  const curbs = Object.values(ROAD_CLASSES).map((c) => (c.curb ? 1 : 0));
  for (let q = 0; q < n.pieces.length; q += PIECE) pieces[q + 1] = curbs[pieces[q + 1]!]!;
  const count = n.nx * n.nz;
  const cells = new Float32Array(4 * count);
  for (let k = 0; k < count; k++) cells.set([n.cells[3 * k]!, n.cells[3 * k + 1]!, n.cells[3 * k + 2]!], 4 * k);
  const list = new Float32Array(ROW * Math.max(1, Math.ceil(n.list.length / ROW)));
  list.set(n.list);
  const drives = rows(n.drives.length / DRIVE, DRIVES, DRIVE);
  drives.set(n.drives);
  return { pieces, drives, cells, list };
}

/** A pool's coping: its width (m; look only). */
const POOL_RIM = 0.35;
/**
 * The paved color at `w` from what its lookup cell lists, by `roadPiece`, `roadDrive` and `roadEntry`; `at`: the same place for the paint.
 *
 * `foot`: the pixel's two sides on the ground (m). Looking along a street from a few meters up they are a hand wide and a hundred meters long, so
 * each edge goes by the pixel's size across it (`roadWide`), never by its longest side. `fade` (a generated town): a road narrower than such a
 * pixel gives way to the paved share of the ground round it; `drawn`: how much of that share the roads drawn here are.
 */
export const ROAD_IN = `
float roadWide(vec2 n, mat2 foot) { return max(abs(dot(n, foot[0])) + abs(dot(n, foot[1])), 1e-3); }
vec3 lotAsphalt(vec2 w, float p, float plain) {
  float close = 1.0 - smoothstep(0.05, 0.6, p);
  return ${vec(LOT_COLOR)} * (0.88 + 0.24 * mix(streetNoise(w / 7.0), 0.5, plain)) * (1.0 + 0.2 * close * (streetHash(floor(w * 12.0)) - 0.5));
}
vec3 lotConcrete(vec2 w, float plain) { return ${vec(STREET_COLOR.concrete)} * (0.84 + 0.2 * mix(streetNoise(w / 2.6), 0.5, plain)); }
// Crushed limestone, as on farm lanes: grains close by, worn patches farther off.
vec3 lotGravel(vec2 w, float p, float plain) {
  float close = 1.0 - smoothstep(0.03, 0.4, p);
  return ${vec(STREET_COLOR.gravel)} * (0.8 + 0.36 * mix(streetNoise(w / 3.1), 0.5, plain)) * (1.0 + 0.35 * close * (streetHash(floor(w * 22.0)) - 0.5));
}
// A lot's color at w and how much of the pixel (p m across) it covers: its asphalt and gravel (stone: the gravel alone), its concrete, the paint on them, islands with and without
// their curbs, and a pool with and without its coping (padIn and onRoadStall in core/terrain/roads.ts).
vec4 lotPaint(vec2 w, float p, float plain, float black, float stone, float red, float pale, float lines, float isle, float green, float pool, float wet) {
  float paved = min(black + pale, 1.0);
  float cover = max(paved - green, 0.0);
  if (cover <= 0.0) return vec4(0.0);
  vec3 asphalt = mix(lotAsphalt(w, p, plain), lotGravel(w, p, plain), min(stone / max(black, 1e-4), 1.0));
  asphalt = mix(asphalt, ${vec(STREET_COLOR.track)} * (0.9 + 0.2 * mix(streetNoise(w / 5.0), 0.5, plain)), min(red / max(black, 1e-4), 1.0));
  vec3 concrete = lotConcrete(w, plain);
  vec3 c = mix(asphalt, concrete, clamp((pale + isle - green) / cover, 0.0, 1.0));
  c = mix(c, ${vec(STREET_COLOR.paint)}, lines * (0.82 + 0.18 * streetNoise(w / 1.3)));
  // A pool in its deck: a pale coping, and the water within it.
  c = mix(c, ${vec(STREET_COLOR.paint)} * 0.75, min(pool / cover, 1.0));
  return vec4(mix(c, ${vec(STREET_COLOR.pool)} * (0.85 + 0.3 * mix(streetNoise(w / 0.9), 0.5, plain)), min(wet / cover, 1.0)), cover);
}
vec4 roadIn(vec2 w, mat2 foot, vec4 cell, vec2 at, bool fade, out float drawn) {
  drawn = 0.0;
  if (cell.y + cell.z < 0.5) return vec4(0.0);
  int from = int(cell.x + 0.5);
  int np = int(cell.y + 0.5);
  int nd = int(cell.z + 0.5);
  vec2 px = max(abs(foot[0]) + abs(foot[1]), vec2(1e-4));
  float p = max(px.x, px.y);
  // Far away a road is thinner than a pixel: its share of the pixel instead of its edge.
  float afar = smoothstep(1.0, 4.0, p);
  float d = 1e6;
  float curb = 1.0;
  float edge = p;
  // What no road covers of the pixel, and what no asphalt does.
  float bare = 1.0;
  float pale = 1.0;
  // The distance to the nearest edge (pieceDistance in roads.ts).
  for (int k = 0; k < np; k++) {
    int q = roadEntry(from + k);
    vec4 a = roadPiece(q, 0);
    vec4 b = roadPiece(q, 1);
    float e;
    float away;
    vec2 n;
    if (a.x < 0.5) {
      vec2 r = b.zw - b.xy;
      float l2 = dot(r, r);
      vec2 off = w - b.xy - (l2 > 0.0 ? clamp(dot(w - b.xy, r) / l2, 0.0, 1.0) : 0.0) * r;
      away = length(off);
      n = away > 1e-3 ? off / away : l2 > 0.0 ? vec2(-r.y, r.x) / sqrt(l2) : vec2(1.0, 0.0);
      e = away - a.z;
    } else {
      vec4 c = roadPiece(q, 2);
      vec2 u = w - b.xy;
      float l = length(u);
      float on = dot(u, b.zw);
      float turn = u.y * b.z - u.x * b.w;
      float side = abs(turn);
      n = u / max(l, 1e-3);
      if (a.x > 1.5) e = on >= l * c.x && on * c.x + side * c.y <= c.z ? a.w - l : 1e6;
      else if (on >= l * c.x) {
        away = abs(l - a.w);
        e = away - a.z;
      } else {
        vec2 off = vec2(on - a.w * c.x, side - a.w * c.y);
        away = length(off);
        if (away > 1e-3) n = (off.x * b.zw + (turn < 0.0 ? -off.y : off.y) * vec2(-b.w, b.z)) / away;
        e = away - a.z;
      }
    }
    float wide = roadWide(n, foot);
    if (e < d) {
      d = e;
      curb = a.y;
      edge = wide;
    }
    if (afar > 0.0 && e < 1e5) {
      float outer = a.y * ${f(STREETS.curb)};
      float inner = a.y * ${f(STREETS.gutter)};
      if (a.x > 1.5) {
        // (A corner is only as wide as its street: gone where the pixel is.)
        float seen = 1.0 - smoothstep(1.0, 4.0, wide);
        bare *= 1.0 - seen * clamp(0.5 - (e - outer) / wide, 0.0, 1.0);
        pale *= 1.0 - seen * clamp(0.5 - (e + inner) / wide, 0.0, 1.0);
      } else {
        float seen = fade ? 1.0 - smoothstep(${f(TOWN_VIEW.roads[0])}, ${f(TOWN_VIEW.roads[1])}, wide) : 1.0;
        bare *= 1.0 - seen * streetSpan(away, -a.z - outer, a.z + outer, wide);
        pale *= 1.0 - seen * streetSpan(away, -a.z + inner, a.z - inner, wide);
        drawn += seen * 2.0 * (a.z + outer) / ${f(ROADS.cell)};
      }
    }
  }
  float road = mix(clamp(0.5 - (d - curb * ${f(STREETS.curb)}) / edge, 0.0, 1.0), 1.0 - bare, afar);
  // The driveways and walks (onDriveIn and onWalk in roads.ts).
  float drive = 0.0;
  float along = 0.0;
  // (A lot's way in, of what the lot is: 1 asphalt, 2 concrete, 3 gravel.)
  float way = 0.0;
  float flare = ${f(STREETS.flare)} * clamp(1.0 - d / ${f(STREETS.flareLength)}, 0.0, 1.0);
  // (In a town they are part of the ground's paved share from there on.)
  float near = fade ? 1.0 - smoothstep(${f(TOWN_VIEW.roads[0])}, ${f(1.5 * TOWN_VIEW.roads[0])}, p) : 1.0;
  if (near <= 0.0) nd = 0;
  // A lot's strips: asphalt and gravel together, gravel, concrete, paint, islands, and islands inside their curbs.
  float black = 0.0;
  float stone = 0.0;
  float red = 0.0;
  float pale_ = 0.0;
  float lines = 0.0;
  float isle = 0.0;
  float green = 0.0;
  float pool = 0.0;
  float wet = 0.0;
  // A ball field's bare soil, and the lines on it and on the grass.
  float clay = 0.0;
  float chalk = 0.0;
  for (int k = 0; k < nd; k++) {
    int q = roadEntry(from + np + k);
    vec4 a = roadDrive(q, 0);
    vec4 b = roadDrive(q, 1);
    vec2 u = w - a.xy;
    float s = dot(u, a.zw);
    float v = u.x * a.w - u.y * a.z;
    if (b.y < 0.0) {
      float along_ = max(dot(abs(a.zw), px), 1e-4);
      float over = max(dot(abs(a.wz), px), 1e-4);
      if (b.z > 0.0) {
        const float LINE = ${f(PARKING.line / 2)};
        float field = streetSpan(s, -LINE, b.x + LINE, along_) * streetSpan(v, b.y - LINE, LINE - b.y, over);
        bool grass = b.z >= ${f(CHALK)};
        float drawn_ = field * max(stallLines(s, grass ? b.z - ${f(CHALK)} : b.z, along_), streetSpan(v - b.w, -LINE, LINE, over));
        if (grass) chalk = max(chalk, drawn_);
        else lines = max(lines, drawn_);
        continue;
      }
      float c = streetSpan(s, 0.0, b.x, along_) * streetSpan(v, b.y, -b.y, over);
      if (b.z > -0.5) {
        black += c;
        if (b.z < -0.3) red += c;
        else if (b.z < -0.125) stone += c;
      }
      else if (b.z > -1.5) pale_ += c;
      else if (b.z < -4.5) clay *= 1.0 - c;
      else if (b.z < -3.5) {
        float R = abs(b.w);
        float in_ = b.w < 0.0 ? R : ${f(CLAY_IN)} * R;
        clay += (1.0 - clay) * c * clamp(0.5 - (length(vec2(s - in_, v + b.y + in_)) - R) / p, 0.0, 1.0);
      }
      else if (b.z < -2.5) {
        pool += c;
        wet += streetSpan(s, ${f(POOL_RIM)}, b.x - ${f(POOL_RIM)}, along_) * streetSpan(v, b.y + ${f(POOL_RIM)}, -b.y - ${f(POOL_RIM)}, over);
      } else {
        isle += c;
        green += streetSpan(s, ${f(STREETS.curb)}, b.x - ${f(STREETS.curb)}, along_) * streetSpan(v, b.y + ${f(STREETS.curb)}, -b.y - ${f(STREETS.curb)}, over);
      }
      continue;
    }
    float hw = b.y + step(1.0, b.y) * flare;
    vec2 m = abs(a.zw);
    float c = streetSpan(s, 0.0, b.x, max(dot(m, px), 1e-4)) * streetSpan(v, -hw, hw, max(dot(m.yx, px), 1e-4));
    if (c > drive) {
      drive = c;
      along = b.x - s;
      way = b.z == 0.0 ? b.w : 0.0;
    }
    if (b.z != 0.0) {
      float far = b.w > 0.0 ? b.w : ${f(ROADS.walkBed + 2 * STREETS.walkHalf)};
      float ps = max(dot(m, px), 1e-4);
      float pv = max(dot(m.yx, px), 1e-4);
      float e = streetSpan(s, 0.0, far, ps) * streetSpan(v, b.z - ${f(STREETS.walkHalf)}, b.z + ${f(STREETS.walkHalf)}, pv);
      float on = far - s;
      if (b.w == 0.0) {
        float g = streetSpan(s, ${f(ROADS.walkBed)}, far, ps) * streetSpan(v, min(0.0, b.z), max(0.0, b.z), pv);
        if (g > e) {
          e = g;
          on = abs(v);
        }
      }
      if (e > drive) {
        drive = e;
        along = on;
        way = 0.0;
      }
    }
  }
  // (Of what is road in the pixel, what isn't asphalt is gutter and curb: at a crossing, where one road's middle hides the other's gutter, none.)
  float rim = clamp(1.0 - (1.0 - pale) / max(1.0 - bare, 1e-4), 0.0, 1.0);
  vec4 street = streetPaint(at, p, edge, smoothstep(2.0, 8.0, p), d, road, drive * near, 0.0, along, 0.0, afar, curb * ${f(STREETS.gutter)}, rim, curb);
  if (way > 0.5 && street.a > 0.0) {
    float even = smoothstep(2.0, 8.0, p);
    vec3 as = way > 2.5 ? lotGravel(at, p, even) : way > 1.5 ? lotConcrete(at, even) : lotAsphalt(at, p, even);
    // (Over the gutter, to the street's asphalt.)
    street = vec4(mix(street.rgb, as, min(drive * near / street.a, 1.0) * clamp(0.5 + (d + curb * ${f(STREETS.gutter)}) / edge, 0.0, 1.0)), street.a);
  }
  // (A field lies on no lot.)
  float marked = (clay + chalk * (1.0 - clay)) * near;
  if (marked > 0.0) {
    vec3 soil = mix(${vec(STREET_COLOR.clay)} * (0.86 + 0.28 * mix(streetNoise(at / 2.3), 0.5, smoothstep(2.0, 8.0, p))), ${vec(STREET_COLOR.paint)} * 0.9, chalk / max(clay + chalk * (1.0 - clay), 1e-4));
    float all = street.a + marked * (1.0 - street.a);
    street = vec4(mix(soil, street.rgb, street.a / all), all);
  }
  if (black + pale_ <= 0.0) return street;
  vec4 lot = lotPaint(at, p, smoothstep(2.0, 8.0, p), black, stone, red, pale_, lines, isle, green, pool, wet) * vec4(1.0, 1.0, 1.0, near);
  float cover = street.a + lot.a * (1.0 - street.a);
  return vec4(mix(lot.rgb, street.rgb, street.a / max(cover, 1e-4)), cover);
}`;

export class RoadLayer {
  readonly uniforms = {
    roadOn: { value: 0 },
    roadPieces: { value: null as THREE.Texture | null },
    roadDrives: { value: null as THREE.Texture | null },
    roadCells: { value: null as THREE.Texture | null },
    roadList: { value: null as THREE.Texture | null },
    /** The lookup's first corner (x, z) and its cells (x, z). */
    roadGrid: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  private last: RoadNet | null = null;

  constructor() {
    this.fill({ pieces: rows(1, PIECES, PIECE), drives: rows(1, DRIVES, DRIVE), cells: new Float32Array(4), list: new Float32Array(ROW) }, 1, 1);
  }

  private fill(t: RoadTexels, nx: number, nz: number): void {
    const u = this.uniforms;
    const make = (slot: { value: THREE.Texture | null }, data: Float32Array, w: number, h: number, format: THREE.PixelFormat) => {
      slot.value?.dispose();
      const tex = new THREE.DataTexture(data, w, h, format, THREE.FloatType);
      tex.minFilter = tex.magFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      slot.value = tex;
    };
    make(u.roadPieces, t.pieces, (PIECES * PIECE) / 4, t.pieces.length / (PIECES * PIECE), THREE.RGBAFormat);
    make(u.roadDrives, t.drives, (DRIVES * DRIVE) / 4, t.drives.length / (DRIVES * DRIVE), THREE.RGBAFormat);
    make(u.roadCells, t.cells, nx, nz, THREE.RGBAFormat);
    make(u.roadList, t.list, ROW, t.list.length / ROW, THREE.RedFormat);
  }

  /** Draw these roads (null: none). */
  set(n: RoadNet | null): void {
    if (n === this.last) return;
    this.last = n;
    this.uniforms.roadOn.value = n ? 1 : 0;
    if (!n) return;
    this.fill(roadTexels(n), n.nx, n.nz);
    this.uniforms.roadGrid.value.set(n.x0, n.z0, n.nx, n.nz);
  }

  /** `roadSurface(w, foot)`: the paved color at world (x, z) and, in alpha, how much of the pixel (`foot`: its two sides, m) it covers. After
   *  StreetLayer.glslHead, whose paint it uses. */
  static readonly glslHead = `
uniform float roadOn;
uniform sampler2D roadPieces;
uniform sampler2D roadDrives;
uniform sampler2D roadCells;
uniform sampler2D roadList;
uniform vec4 roadGrid;
vec4 roadPiece(int q, int k) { return texelFetch(roadPieces, ivec2((q % ${PIECES}) * ${PIECE / 4} + k, q / ${PIECES}), 0); }
vec4 roadDrive(int q, int k) { return texelFetch(roadDrives, ivec2((q % ${DRIVES}) * ${DRIVE / 4} + k, q / ${DRIVES}), 0); }
int roadEntry(int k) { return int(texelFetch(roadList, ivec2(k % ${ROW}, k / ${ROW}), 0).r + 0.5); }
${ROAD_IN}
vec4 roadSurface(vec2 w, mat2 foot) {
  vec2 at = floor((w - roadGrid.xy) / ${f(ROADS.cell)});
  if (at.x < 0.0 || at.y < 0.0 || at.x >= roadGrid.z || at.y >= roadGrid.w) return vec4(0.0);
  float drawn;
  return roadIn(w, foot, texelFetch(roadCells, ivec2(at), 0), w, false, drawn);
}`;
}
