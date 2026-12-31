/**
 * Streets, curbs, driveways and parking stalls in the ground material (Spec 06 REND-35): the town's
 * paving data (Spec 05 v1.6) as three small textures, and the shader that works out each pixel from
 * them with the same rules as `surfaceAt` and `onStallLine` (src/core/terrain/paving.ts).
 */
import * as THREE from "three";
import { PARK_PATHS, PARKING, STREETS } from "../config/terrain";
import { ARM, STALL_PITCH } from "../core/terrain/paving";
import type { Paving } from "../core/terrain/paving";
import type { GroundCover } from "../core/terrain/roughness";

/** Linear reflectances: worn asphalt, broom-finished concrete (a little lighter than old slabs),
 *  white traffic paint; a running track's red rubber and a ball field's red clay (estimates). */
export const STREET_COLOR = { asphalt: [0.115, 0.115, 0.115], concrete: [0.4, 0.39, 0.365], paint: [0.82, 0.82, 0.8], pool: [0.04, 0.3, 0.38], gravel: [0.33, 0.3, 0.25], track: [0.24, 0.062, 0.04], clay: [0.3, 0.135, 0.07] } as const;

/** The paving data as the shader reads it: one texel per crossing (its arms), one per lot (its
 *  driveway) and four per block (its stalls, and the paved ground it has: its own lot, or the paved zone
 *  it lies in, of `zones`) and one for the green pockets in it: how far from the block's middle they
 *  start and end in x and in z, on all four sides alike. */
export function streetTexels(p: Paving, zones: GroundCover["rects"] = []): { arms: { data: Uint8Array; nx: number; nz: number } } & Record<"drives" | "stalls", { data: Float32Array; nx: number; nz: number }> {
  const blocks = new Float32Array(16 * p.nx * p.nz);
  for (let k = 0; k < p.nx * p.nz; k++) {
    blocks.set(p.stalls.subarray(8 * k, 8 * k + 8), 16 * k);
    blocks.set(p.blockLots.subarray(4 * k, 4 * k + 4), 16 * k + 8);
    const x = p.x0 + ((k % p.nx) + 0.5) * p.blockX;
    const z = p.z0 + (Math.floor(k / p.nx) + 0.5) * p.blockZ;
    const r = zones.find((q) => !q.green && x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
    if (r) blocks.set([r.x0, r.z0, r.x1, r.z1], 16 * k + 8);
    // (The one south-east of the middle stands for the four.)
    const g = zones.find((q) => q.green && q.x0 >= x && q.x0 < x + p.blockX / 2 && q.z0 >= z && q.z0 < z + p.blockZ / 2);
    if (g) blocks.set([g.x0 - x, g.x1 - x, g.z0 - z, g.z1 - z], 16 * k + 12);
  }
  return {
    arms: { data: p.arms, nx: p.nx + 1, nz: p.nz + 1 },
    drives: { data: p.drives, nx: p.nx * p.lots, nz: 2 * p.nz },
    stalls: { data: blocks, nx: 4 * p.nx, nz: p.nz },
  };
}

/** A paved lot's shade against the pavement texture: weathered dark, between the streets' asphalt and
 *  old concrete, so its white lines read (the user, 2026-12-21). */
export const LOT_SHADE = 0.5;

/** A cover with streets, split for drawing: its paved zones and the greens in them, drawn sharp by the shader, and the rest,
 *  drawn from the blended mask. Without streets all of it is the rest. */
export function splitCover(c: GroundCover): { lots: GroundCover["rects"]; rest: GroundCover } {
  const lots = c.rects.filter((r) => r.kind === "pavement" || r.green);
  if (!c.paving) return { lots: [], rest: c };
  return { lots, rest: { ...c, rects: c.rects.filter((r) => r.kind !== "pavement" && !r.green) } };
}

const f = (v: number) => v.toFixed(4);
const vec = (c: readonly number[]) => `vec3(${c.map(f).join(", ")})`;

export class StreetLayer {
  readonly uniforms = {
    streetOn: { value: 0 },
    streetArms: { value: null as THREE.Texture | null },
    streetDrives: { value: null as THREE.Texture | null },
    streetStalls: { value: null as THREE.Texture | null },
    /** First center lines (x, z), block pitch (x, z). */
    streetGrid: { value: new THREE.Vector4(0, 0, 1, 1) },
    /** Blocks (x, z), lots per block, where the first lot starts (m). */
    streetSize: { value: new THREE.Vector4(1, 1, 1, 0) },
    streetLot: { value: 1 },
    /** The park's rectangle: x0, z0, x1, z1 (m; empty for none). */
    streetPark: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  private last: Paving | null = null;
  private lastZones = "";

  constructor() {
    const none = { data: new Float32Array(4), nx: 1, nz: 1 };
    this.fill({ arms: { data: new Uint8Array(1), nx: 1, nz: 1 }, drives: none, stalls: { ...none, data: new Float32Array(4) } });
  }

  private fill(t: ReturnType<typeof streetTexels>): void {
    const u = this.uniforms;
    const a = new THREE.DataTexture(t.arms.data, t.arms.nx, t.arms.nz, THREE.RedFormat, THREE.UnsignedByteType);
    a.unpackAlignment = 1;
    const floats = (d: { data: Float32Array; nx: number; nz: number }) => new THREE.DataTexture(d.data, d.nx, d.nz, THREE.RGBAFormat, THREE.FloatType);
    for (const [slot, tex] of [[u.streetArms, a], [u.streetDrives, floats(t.drives)], [u.streetStalls, floats(t.stalls)]] as const) {
      slot.value?.dispose();
      tex.minFilter = tex.magFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      slot.value = tex;
    }
  }

  /** Draw this town's streets, lots and paved zones (no paving: none). */
  set(p: Paving | null, zones: GroundCover["rects"]): void {
    const key = JSON.stringify(zones);
    if (p === this.last && key === this.lastZones) return;
    this.last = p;
    this.lastZones = key;
    this.uniforms.streetOn.value = p ? 1 : 0;
    if (!p) return;
    this.fill(streetTexels(p, zones));
    this.uniforms.streetGrid.value.set(p.x0, p.z0, p.blockX, p.blockZ);
    this.uniforms.streetSize.value.set(p.nx, p.nz, p.lots, p.lotStart);
    this.uniforms.streetLot.value = p.lotWidth;
    const k = p.park;
    this.uniforms.streetPark.value.set(k?.x0 ?? 0, k?.z0 ?? 0, k?.x1 ?? 0, k?.z1 ?? 0);
  }

  /** `streetSurface(w, px, mouth)`: the paved color at world (x, z) and, in alpha, how much of the pixel
   *  (`px` m across in x and z) it covers; `stallPaint(w, px)`: the same for the stall lines' paint. */
  static readonly glslHead = `
uniform float streetOn;
uniform sampler2D streetArms;
uniform sampler2D streetDrives;
uniform sampler2D streetStalls;
uniform vec4 streetGrid;
uniform vec4 streetSize;
uniform float streetLot;
uniform vec4 streetPark;
float streetHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float streetNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 t = fract(p);
  t = t * t * (3.0 - 2.0 * t);
  return mix(mix(streetHash(i), streetHash(i + vec2(1.0, 0.0)), t.x), mix(streetHash(i + vec2(0.0, 1.0)), streetHash(i + vec2(1.0)), t.x), t.y);
}
// The share of a pixel w wide, centred at a, that lies between lo and hi.
float streetSpan(float a, float lo, float hi, float w) {
  return clamp(min(a + 0.5 * w, hi) - max(a - 0.5 * w, lo), 0.0, w) / w;
}
// How much of the pixel at w is a paved lot; and, in y, where the lot runs out to the curb and through
// it: a lane's mouth.
vec2 pavedLot(vec2 w, vec2 px) {
  vec2 b = clamp(floor((w - streetGrid.xy) / streetGrid.zw), vec2(0.0), streetSize.xy - 1.0);
  vec4 r = texelFetch(streetStalls, ivec2(4.0 * b.x + 2.0, b.y), 0);
  if (r.z <= r.x) return vec2(0.0);
  float a = streetSpan(w.x, r.x, r.z, px.x) * streetSpan(w.y, r.y, r.w, px.y);
  if (a > 0.0) {
    vec4 g = texelFetch(streetStalls, ivec2(4.0 * b.x + 3.0, b.y), 0);
    vec2 m = abs(w - streetGrid.xy - (b + 0.5) * streetGrid.zw);
    if (g.y > g.x) a *= 1.0 - streetSpan(m.x, g.x, g.y, px.x) * streetSpan(m.y, g.z, g.w, px.y);
  }
  float from = r.x - streetGrid.x - b.x * streetGrid.z;
  return vec2(a, from > 0.0 && from < ${f(STREETS.half + STREETS.curb)} ? streetSpan(w.y, r.y, r.w, px.y) : 0.0);
}
// The share of a pixel w wide that lines at every multiple of the pitch cover, a from one of them;
// where the pixel is wider than half a pitch, their average.
float stallLines(float a, float pitch, float w) {
  const float HALF = ${f(PARKING.line / 2)};
  a -= pitch * floor(a / pitch + 0.5);
  return mix(streetSpan(a, -HALF, HALF, w), 2.0 * HALF / pitch, smoothstep(0.25, 0.5, w / pitch));
}
// Parking stall lines (onStallLine in paving.ts).
vec4 stallPaint(vec2 w, vec2 px) {
  vec2 b = floor((w - streetGrid.xy) / streetGrid.zw);
  if (b.x < 0.0 || b.y < 0.0 || b.x >= streetSize.x || b.y >= streetSize.y) return vec4(0.0);
  vec4 r = texelFetch(streetStalls, ivec2(4.0 * b.x, b.y), 0);
  if (r.z <= r.x) return vec4(0.0);
  vec4 q = texelFetch(streetStalls, ivec2(4.0 * b.x + 1.0, b.y), 0);
  const float HALF = ${f(PARKING.line / 2)};
  const float PITCH = ${f(STALL_PITCH)};
  const float LONG = ${f(PARKING.length)};
  float field = streetSpan(w.x, r.x - HALF, r.z + HALF, px.x) * streetSpan(w.y, r.y - HALF, r.w + HALF, px.y);
  if (field <= 0.0) return vec4(0.0);
  // Along a row (from its start) and across it (from its spine), and the pixel's size that way.
  bool alongX = q.x > 0.5;
  float s = alongX ? w.x - r.x : w.y - r.y;
  float mid = abs(s - 0.5 * (alongX ? r.z - r.x : r.w - r.y));
  float d = (alongX ? w.y : w.x) - q.y;
  vec2 p = alongX ? px : px.yx;
  float near = d - PITCH * floor(d / PITCH + 0.5);
  float row = mix(streetSpan(near, -LONG, LONG, p.y), 2.0 * LONG / PITCH, smoothstep(0.25, 0.5, p.y / PITCH));
  float lines = max(row * stallLines(s, ${f(PARKING.width)}, p.x), stallLines(d, PITCH, p.y));
  float gap = q.w > q.z ? streetSpan(mid, q.z + HALF, q.w - HALF, p.x) : 0.0;
  // Worn by tires and weather, more in some places than others.
  float worn = 0.82 + 0.18 * streetNoise(w / 1.3);
  return vec4(${vec(STREET_COLOR.paint)}, field * lines * (1.0 - gap) * worn);
}
// How much of the pixel at w is on one of the park's paths (pathDistance in paving.ts).
float parkPath(vec2 w, float p) {
  if (streetPark.z <= streetPark.x) return 0.0;
  const float E = ${f(PARK_PATHS.edge)};
  const float HALF = ${f(PARK_PATHS.half)};
  vec2 u = abs(w - 0.5 * (streetPark.xy + streetPark.zw));
  vec2 a = 0.5 * (streetPark.zw - streetPark.xy) - E;
  float o = max(u.x - a.x, u.y - a.y);
  if (o > E) return 0.0;
  float middle = length(u);
  float round_ = max(${f(PARK_PATHS.ring[0])} - middle, middle - ${f(PARK_PATHS.ring[1])});
  float diagonal = max(max(abs(u.x * a.y - u.y * a.x) / length(a) - HALF, ${f(PARK_PATHS.ring[0])} - middle), o);
  float entry = max(min(u.x, u.y) - HALF, -o);
  return clamp(0.5 - min(min(abs(o) - HALF, round_), min(diagonal, entry)) / p, 0.0, 1.0);
}
// The color of what is paved in a pixel p m across at w: d m from the curb face, how much of it is road, driveway and path, how far
// along its driveway from the street, the gutter's width and, from afar, the share of the road that is concrete; curb 0: it has none.
// edge: the pixel's size across the nearest edge; plain: 0 to 1, how far the mottling is lost in the pixel.
vec4 streetPaint(vec2 w, float p, float edge, float plain, float d, float road, float drive, float path, float along, float mouth, float afar, float gutter, float share, float curb) {
  float cover = max(max(road, drive), path);
  if (cover <= 0.0) return vec4(0.0);
  float close = 1.0 - smoothstep(0.05, 0.6, p);
  // Asphalt, mottled by wear and patching, and by its grain close up.
  vec3 asphalt = ${vec(STREET_COLOR.asphalt)} * (0.86 + 0.28 * mix(streetNoise(w / 5.0), 0.5, plain)) * (1.0 + 0.25 * close * (streetHash(floor(w * 12.0)) - 0.5));
  vec3 concrete = ${vec(STREET_COLOR.concrete)} * (0.9 + 0.2 * mix(streetNoise(w / 1.7), 0.5, plain));
  // Concrete from the gutter's edge out; from afar off, its share of the street.
  float rim = curb * mix(clamp(0.5 + (d + gutter) / edge, 0.0, 1.0), share, afar);
  // The curb: a dark line along its foot, where no driveway cuts it, and a lighter top.
  float foot = curb * clamp(0.5 + d / edge, 0.0, 1.0) * clamp(0.5 - (d - 0.05) / edge, 0.0, 1.0);
  concrete *= 1.0 - 0.45 * foot * (1.0 - drive) * (1.0 - mouth) * (1.0 - afar);
  // Driveway joints every 3 m.
  float s = abs(fract(along / 3.0 + 0.5) - 0.5) * 3.0;
  concrete *= 1.0 - 0.35 * close * clamp(1.0 - s / 0.03, 0.0, 1.0) * step(0.2, d) * step(0.5, drive);
  vec3 c = mix(asphalt, concrete, max(max(rim, drive * step(0.0, d)), path));
  return vec4(c, cover);
}
bool streetArm(int bits, int arm) { return (bits & arm) != 0; }
vec4 streetSurface(vec2 w, vec2 px, float mouth) {
  vec2 g = (w - streetGrid.xy) / streetGrid.zw;
  vec2 ij = floor(g + 0.5);
  if (ij.x < 0.0 || ij.y < 0.0 || ij.x > streetSize.x || ij.y > streetSize.y) return vec4(0.0);
  int bits = int(texelFetch(streetArms, ivec2(ij), 0).r * 255.0 + 0.5);
  vec2 dv = w - (streetGrid.xy + ij * streetGrid.zw);
  vec2 a = abs(dv);
  const float H = ${f(STREETS.half)};
  const float R = ${f(STREETS.cornerRadius)};
  const float EDGE = ${f(STREETS.half + STREETS.curb)};
  bool ns = streetArm(bits, dv.y > 0.0 ? ${ARM.south} : ${ARM.north});
  bool ew = streetArm(bits, dv.x > 0.0 ? ${ARM.east} : ${ARM.west});
  // Signed distance to the curb face (curbDistance in paving.ts).
  float d = R - length(vec2(ns ? max(R - a.x + H, 0.0) : 0.0, ew ? max(R - a.y + H, 0.0) : 0.0));
  if (!ns && !ew) d = bits != 0 ? max(a.x, a.y) - H : 1e6;
  float p = max(px.x, px.y);
  // Far away a street is thinner than a pixel: its exact share of the pixel instead of its edge.
  float afar = smoothstep(1.0, 4.0, p);
  float wide = 1.0 - (1.0 - (ns ? streetSpan(dv.x, -EDGE, EDGE, px.x) : 0.0)) * (1.0 - (ew ? streetSpan(dv.y, -EDGE, EDGE, px.y) : 0.0));
  // (No curb across a lane's mouth.)
  float road = mix(clamp(0.5 - (d - ${f(STREETS.curb)} * (1.0 - mouth)) / p, 0.0, 1.0), wide, afar);
  // The lot's driveway (onDrive in paving.ts).
  float drive = 0.0;
  float bi = floor(g.x);
  float row = dv.y > 0.0 ? 2.0 * ij.y : 2.0 * ij.y - 1.0;
  float lx = w.x - streetGrid.x - bi * streetGrid.z - streetSize.w;
  float lot = floor(lx / streetLot);
  if (bi >= 0.0 && bi < streetSize.x && row >= 0.0 && row < 2.0 * streetSize.y && lot >= 0.0 && lot < streetSize.z) {
    vec4 q = texelFetch(streetDrives, ivec2(bi * streetSize.z + lot, row), 0);
    if (q.z > 0.0) {
      float off = lx - (lot + 0.5) * streetLot - q.x;
      float hw = q.z + step(1.0, q.z) * ${f(STREETS.flare)} * clamp(1.0 - (a.y - H) / ${f(STREETS.flareLength)}, 0.0, 1.0);
      drive = streetSpan(off, -hw, hw, px.x) * streetSpan(a.y, H, q.y + off * q.w, px.y);
    }
  }
  float path = parkPath(w, p) * (1.0 - road);
  return streetPaint(w, p, p, 0.0, d, road, drive, path, a.y - H, mouth, afar, ${f(STREETS.gutter)}, ${f((STREETS.gutter + STREETS.curb) / (STREETS.half + STREETS.curb))}, 1.0);
}`;
}
