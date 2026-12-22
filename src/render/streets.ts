/**
 * Streets, curbs, driveways and parking stalls in the ground material (Spec 06 REND-35): the town's
 * paving data (Spec 05 v1.4) as three small textures, and the shader that works out each pixel from
 * them with the same rules as `surfaceAt` and `onStallLine` (src/core/terrain/paving.ts).
 */
import * as THREE from "three";
import { PARKING, STREETS } from "../config/terrain";
import { ARM, STALL_PITCH } from "../core/terrain/paving";
import type { Paving } from "../core/terrain/paving";
import type { GroundCover } from "../core/terrain/roughness";

/** Linear reflectances: worn asphalt, broom-finished concrete (a little lighter than old slabs), and
 *  white traffic paint. */
export const STREET_COLOR = { asphalt: [0.115, 0.115, 0.115], concrete: [0.4, 0.39, 0.365], paint: [0.82, 0.82, 0.8] } as const;

/** The paving data as the shader reads it: one texel per crossing (its arms), one per lot (its
 *  driveway) and two per block (its stalls). */
export function streetTexels(p: Paving): { arms: { data: Uint8Array; nx: number; nz: number } } & Record<"drives" | "stalls", { data: Float32Array; nx: number; nz: number }> {
  return {
    arms: { data: p.arms, nx: p.nx + 1, nz: p.nz + 1 },
    drives: { data: p.drives, nx: p.nx * p.lots, nz: 2 * p.nz },
    stalls: { data: p.stalls, nx: 2 * p.nx, nz: p.nz },
  };
}

/** A paved lot's shade against the pavement texture: weathered dark, between the streets' asphalt and
 *  old concrete, so its white lines read (the user, 2026-12-21). */
export const LOT_SHADE = 0.5;

/** Most paved lots drawn with sharp edges. */
const MAX_LOTS = 16;

/** A cover with streets, split for drawing: its paved lots, drawn sharp by the shader, and the rest,
 *  drawn from the blended mask. Without streets (or with too many lots) all of it is the rest. */
export function splitCover(c: GroundCover): { lots: GroundCover["rects"]; rest: GroundCover } {
  const lots = c.rects.filter((r) => r.kind === "pavement");
  if (!c.paving || lots.length > MAX_LOTS) return { lots: [], rest: c };
  return { lots, rest: { ...c, rects: c.rects.filter((r) => r.kind !== "pavement") } };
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
    /** Paved lots (x0, z0, x1, z1) and how many. */
    pavedLots: { value: Array.from({ length: MAX_LOTS }, () => new THREE.Vector4()) },
    pavedCount: { value: 0 },
  };
  private last: Paving | null = null;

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

  /** Draw this town's streets and paved lots (no paving: none). */
  set(p: Paving | null, lots: GroundCover["rects"]): void {
    this.uniforms.pavedCount.value = lots.length;
    lots.forEach((r, i) => this.uniforms.pavedLots.value[i]!.set(r.x0, r.z0, r.x1, r.z1));
    if (p === this.last) return;
    this.last = p;
    this.uniforms.streetOn.value = p ? 1 : 0;
    if (!p) return;
    this.fill(streetTexels(p));
    this.uniforms.streetGrid.value.set(p.x0, p.z0, p.blockX, p.blockZ);
    this.uniforms.streetSize.value.set(p.nx, p.nz, p.lots, p.lotStart);
    this.uniforms.streetLot.value = p.lotWidth;
  }

  /** `streetSurface(w, px)`: the paved color at world (x, z) and, in alpha, how much of the pixel
   *  (`px` m across in x and z) it covers; `stallPaint(w, px)`: the same for the stall lines' paint. */
  static readonly glslHead = `
uniform float streetOn;
uniform sampler2D streetArms;
uniform sampler2D streetDrives;
uniform sampler2D streetStalls;
uniform vec4 streetGrid;
uniform vec4 streetSize;
uniform float streetLot;
uniform vec4 pavedLots[${MAX_LOTS}];
uniform int pavedCount;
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
// How much of the pixel at w is a paved lot.
float pavedLot(vec2 w, vec2 px) {
  float a = 0.0;
  for (int i = 0; i < ${MAX_LOTS}; i++) {
    if (i >= pavedCount) break;
    vec4 r = pavedLots[i];
    a = max(a, streetSpan(w.x, r.x, r.z, px.x) * streetSpan(w.y, r.y, r.w, px.y));
  }
  return a;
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
  vec4 r = texelFetch(streetStalls, ivec2(2.0 * b.x, b.y), 0);
  if (r.z <= r.x) return vec4(0.0);
  vec4 q = texelFetch(streetStalls, ivec2(2.0 * b.x + 1.0, b.y), 0);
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
bool streetArm(int bits, int arm) { return (bits & arm) != 0; }
vec4 streetSurface(vec2 w, vec2 px) {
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
  float road = mix(clamp(0.5 - (d - ${f(STREETS.curb)}) / p, 0.0, 1.0), wide, afar);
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
      float hw = q.z + ${f(STREETS.flare)} * clamp(1.0 - (a.y - H) / ${f(STREETS.flareLength)}, 0.0, 1.0);
      drive = streetSpan(off, -hw, hw, px.x) * streetSpan(a.y, H, q.y + off * q.w, px.y);
    }
  }
  float cover = max(road, drive);
  if (cover <= 0.0) return vec4(0.0);
  float close = 1.0 - smoothstep(0.05, 0.6, p);
  // Asphalt, mottled by wear and patching, and by its grain close up.
  vec3 asphalt = ${vec(STREET_COLOR.asphalt)} * (0.86 + 0.28 * streetNoise(w / 5.0)) * (1.0 + 0.25 * close * (streetHash(floor(w * 12.0)) - 0.5));
  vec3 concrete = ${vec(STREET_COLOR.concrete)} * (0.9 + 0.2 * streetNoise(w / 1.7));
  // Concrete from the gutter's edge out; from afar off, its share of the street.
  float rim = mix(clamp(0.5 + (d + ${f(STREETS.gutter)}) / p, 0.0, 1.0), ${f((STREETS.gutter + STREETS.curb) / (STREETS.half + STREETS.curb))}, afar);
  // The curb: a dark line along its foot, where no driveway cuts it, and a lighter top.
  float foot = clamp(0.5 + d / p, 0.0, 1.0) * clamp(0.5 - (d - 0.05) / p, 0.0, 1.0);
  concrete *= 1.0 - 0.45 * foot * (1.0 - drive) * (1.0 - afar);
  // Driveway joints every 3 m.
  float s = abs(fract((a.y - H) / 3.0 + 0.5) - 0.5) * 3.0;
  concrete *= 1.0 - 0.35 * close * clamp(1.0 - s / 0.03, 0.0, 1.0) * step(0.2, d) * step(0.5, drive);
  vec3 c = mix(asphalt, concrete, max(rim, drive * step(0.0, d)));
  return vec4(c, cover);
}`;
}
