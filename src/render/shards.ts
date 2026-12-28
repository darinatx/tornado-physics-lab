/**
 * Flying glass (Spec 06 v1.52, REND-48): the shards of typed buildings' windows as they break. Each stands for the same area of
 * glass; it leaves from where it was in its window, pushed by the pressure there, and flies by drag and gravity in the wind field.
 * It is stopped by standing walls, roofs, floors and slabs, by the sim's own hit tests (clearWay.ts), and lies where it lands. The
 * view's own, like the leaves (Spec 15, decision 27): seeded here, and nothing in the sim feels it.
 *
 * A shard's flight is worked out one step ahead of the picture: the graphics card moves it along a stretch that is already known to
 * be clear, and turns it.
 */
import * as THREE from "three";
import { AIR_DENSITY, GRAVITY } from "../config/atmosphere";
import { BLOCK_MASS, BLOCK_TYPES } from "../config/blockTypes";
import { DEBRIS_COLORS, DEBRIS_KINDS } from "../config/debris";
import { GLASS, SCENE_LIGHTS, SHARDS } from "../config/render";
import { bayOpening } from "../core/blocks/contact";
import { blockToWorld } from "../core/blocks/layout";
import { faceCp, velocityPressure } from "../core/damage/loads";
import { faceTangent, LOCAL_NORMALS } from "../core/damage/layout";
import { dirToWorld } from "../core/impact/envelope";
import type { Vec3 } from "../core/math/vec";
import type { Terrain } from "../core/terrain/roughness";
import type { TornadoState } from "../core/wind/types";
import { windAt } from "../core/wind/windField";
import { createRng } from "../sim/rng";
import type { Breaking } from "./blocks";
import type { ClearWay, WayHit } from "./clearWay";
import { markSlots } from "./uploads";
import { paneCount, paneDelay } from "./windows";

const FREE = 0;
const FLYING = 1;
const LYING = 2;
/** Height a shard lies at on the ground, and kept from a surface it met (m). */
const REST_Y = 0.03;
const OFF = 0.03;
/** A surface facing up more than this holds a shard; one facing up or down less is a wall. */
const FLAT = 0.6;
/** Farther than this from the core (m) it has left the scene. */
const FAR = 8000;
/** ½·ρ·C_D·A / m (1/m): the drag of the sim's glass piece for its size, at window glass's weight. */
const glass = DEBRIS_KINDS.glass;
export const SHARD_DRAG = (0.5 * AIR_DENSITY * (glass.cda / (glass.dims[0] * glass.dims[1]))) / BLOCK_MASS.glass;

/** How fast a pressure `p` (Pa) sends glass out of its opening (m/s). */
export const pushSpeed = (p: number): number => Math.max(SHARDS.kick, Math.sqrt((2 * Math.abs(p) * SHARDS.push) / BLOCK_MASS.glass));

export class ShardField {
  /** Where each one's present stretch began (m) and when (sim s); its velocity along it (m/s) and how long it lasts (s; 0:
   *  it lies); its size (m), how many real ones it stands for, its own number, and whether it lies. */
  readonly from: Float32Array;
  readonly along: Float32Array;
  readonly info: Float32Array;
  readonly state: Uint8Array;
  /** Shards in use at most (a tier's cap). */
  limit: number;
  /** Highest slot in use (+1). */
  inUse = 0;
  /** Steps taken (tests, cost). */
  steps = 0;
  /** Where and how fast it is at its stretch's end, and when that is. */
  private readonly pos: Float64Array;
  private readonly vel: Float32Array;
  private readonly end: Float64Array;
  /** The wall it last hit, while it is in front of it: which way that faces (x, z), how far along that it stands (m), and 1 (0: none). */
  private readonly wall: Float64Array;
  /** What a lying one lies on (null: the ground), and that building's state when it was last looked at. */
  private readonly on: (WayHit["site"] | null)[];
  private readonly rev: Int32Array;
  private rng: () => number;
  private next = 0;
  private owed = 0;

  constructor(
    readonly count: number,
    private readonly seed = 0x91a55,
  ) {
    this.from = new Float32Array(count * 4);
    this.along = new Float32Array(count * 4);
    this.info = new Float32Array(count * 4);
    this.state = new Uint8Array(count);
    this.pos = new Float64Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.end = new Float64Array(count);
    this.wall = new Float64Array(count * 4);
    this.on = new Array<WayHit["site"] | null>(count).fill(null);
    this.rev = new Int32Array(count);
    this.limit = count;
    this.rng = createRng(seed);
  }

  clear(): void {
    this.state.fill(FREE);
    this.info.fill(0);
    this.on.fill(null);
    this.rng = createRng(this.seed);
    this.next = this.owed = this.inUse = 0;
  }

  private tally(state: number): number {
    let n = 0;
    for (let i = 0; i < this.inUse; i++) if (this.state[i] === state) n++;
    return n;
  }
  get flying(): number {
    return this.tally(FLYING);
  }
  get lying(): number {
    return this.tally(LYING);
  }
  /** Where shard i is at its stretch's end (m; tests). */
  at(i: number): Vec3 {
    return { x: this.pos[3 * i]!, y: this.pos[3 * i + 1]!, z: this.pos[3 * i + 2]! };
  }

  /** The next slot within the limit that isn't flying, the oldest lying one first (−1: all are). */
  private take(): number {
    for (let k = 0; k < this.limit; k++) {
      if (this.next >= this.limit) this.next = 0;
      const i = this.next++;
      if (this.state[i] !== FLYING) return i;
    }
    return -1;
  }

  /** The glass of these windows comes out. With fewer slots than shards every window's are thinned alike, each standing for more. */
  release(list: readonly Breaking[], s: TornadoState, terrain: Terrain): void {
    if (!list.length) return;
    let want = 0;
    for (const w of list) want += w.b.bays[w.bay]!.glassArea * SHARDS.perM2;
    let room = 0;
    for (let i = 0; i < this.limit; i++) if (this.state[i] !== FLYING) room++;
    const share = Math.min(1, room / want);
    for (const w of list) this.emit(w, share, s, terrain);
  }

  private emit({ b, bay, at, seed }: Breaking, share: number, s: TornadoState, terrain: Terrain): void {
    const w = b.bays[bay]!;
    const o = bayOpening(b, bay)!;
    const nl = LOCAL_NORMALS[w.face]!;
    const tl = faceTangent(w.face);
    const n = dirToWorld(b, { x: nl.x, y: 0, z: nl.z });
    const t = dirToWorld(b, { x: tl.x, y: 0, z: tl.z });
    const half = w.face % 2 === 0 ? b.width / 2 : b.depth / 2;
    const foot = blockToWorld(b, nl.x * half + tl.x * w.u, 0, nl.z * half + tl.z * w.u);
    const wind = windAt({ x: foot.x, y: (o.y0 + o.y1) / 2, z: foot.z }, s, terrain);
    const p = faceCp(wind, n) * velocityPressure(wind);
    const push = pushSpeed(p);
    const panes = paneCount(2 * o.half);
    this.owed += w.glassArea * SHARDS.perM2 * share;
    const count = Math.floor(this.owed);
    this.owed -= count;
    const { rng } = this;
    const [small, large] = SHARDS.size;
    for (let k = 0; k < count; k++) {
      const i = this.take();
      if (i < 0) return;
      const u = (2 * rng() - 1) * o.half;
      const y = o.y0 + rng() * (o.y1 - o.y0);
      const out = (p > 0 ? -1 : 1) * (rng() < SHARDS.back ? -0.4 : 1);
      const off = out > 0 ? OFF : -BLOCK_TYPES[b.type].wallThickness - OFF;
      const v = out * push * (0.4 + 0.8 * rng());
      const [side, up] = [(rng() - 0.5) * 0.4 * push, (rng() - 0.5) * 0.4 * push];
      const size = small * (large / small) ** rng();
      const t0 = at + paneDelay(seed, Math.min(panes - 1, Math.floor(((u + o.half) / (2 * o.half)) * panes))) + GLASS.fall * rng();
      const [j, q] = [3 * i, 4 * i];
      this.pos[j] = foot.x + t.x * u + n.x * off;
      this.pos[j + 1] = y;
      this.pos[j + 2] = foot.z + t.z * u + n.z * off;
      this.vel[j] = n.x * v + t.x * side;
      this.vel[j + 1] = up;
      this.vel[j + 2] = n.z * v + t.z * side;
      this.info[q] = size;
      // Every shard drawn stands for the same area of glass.
      this.info[q + 1] = w.glassArea / count / (size * size);
      this.info[q + 2] = rng();
      this.info[q + 3] = 0;
      this.state[i] = FLYING;
      this.on[i] = null;
      this.wall[q + 3] = 0;
      this.stretch(i, t0, 0, 0, 0, 0);
      if (i + 1 > this.inUse) this.inUse = i + 1;
    }
  }

  /** From where it is now, at `t0`, along this velocity for `h` s. */
  private stretch(i: number, t0: number, vx: number, vy: number, vz: number, h: number): void {
    const [j, q] = [3 * i, 4 * i];
    this.from[q] = this.pos[j]!;
    this.from[q + 1] = this.pos[j + 1]!;
    this.from[q + 2] = this.pos[j + 2]!;
    this.from[q + 3] = t0;
    this.along[q] = vx;
    this.along[q + 1] = vy;
    this.along[q + 2] = vz;
    this.along[q + 3] = h;
    this.end[i] = t0 + h;
  }

  /** It lies from the end of its present stretch on. */
  private lie(i: number, site: WayHit["site"] | null): void {
    this.state[i] = LYING;
    this.info[4 * i + 3] = 1;
    this.on[i] = site;
    this.rev[i] = site ? site.rev : 0;
  }

  /** Every flying shard on until its stretch reaches past sim time `t`; those lying on a building that changed fall if it is gone from
   *  under them. */
  update(t: number, s: TornadoState, terrain: Terrain, way: Pick<ClearWay, "hit">, maxY: number): void {
    const { pos: P, vel: V, wall: W, state } = this;
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < this.inUse; i++) {
      if (state[i] === FREE) continue;
      const j = 3 * i;
      if (state[i] === LYING) {
        const site = this.on[i];
        if (!site || site.rev === this.rev[i]) continue;
        this.rev[i] = site.rev;
        a.x = b.x = P[j]!;
        a.z = b.z = P[j + 2]!;
        a.y = P[j + 1]! + 0.1;
        b.y = P[j + 1]! - 0.1;
        if (way.hit(a, b)) continue;
        state[i] = FLYING;
        this.info[4 * i + 3] = 0;
        V[j] = V[j + 1] = V[j + 2] = W[4 * i + 3] = 0;
        this.stretch(i, t, 0, 0, 0, 0);
      }
      while (state[i] === FLYING && this.end[i]! <= t) {
        const t0 = this.end[i]!;
        // (Where the picture's own steps are longer, one that reaches past it.)
        const h = Math.max(SHARDS.step, Math.min(SHARDS.maxStep, t - t0 + SHARDS.step / 2));
        this.steps++;
        a.x = P[j]!;
        a.y = P[j + 1]!;
        a.z = P[j + 2]!;
        const w = windAt(a, s, terrain);
        let rx = w.x - V[j]!;
        const ry = w.y - V[j + 1]!;
        let rz = w.z - V[j + 2]!;
        const o = 4 * i;
        if (W[o + 3]) {
          // The air can't blow through the wall it hit: the nearer that is, the more it runs along it.
          const [nx, nz] = [W[o]!, W[o + 1]!];
          const off = a.x * nx + a.z * nz - W[o + 2]!;
          if (off < 0 || off > SHARDS.still) W[o + 3] = 0;
          else {
            const into = Math.min(0, w.x * nx + w.z * nz) * (1 - off / SHARDS.still);
            rx -= into * nx;
            rz -= into * nz;
          }
        }
        const f = SHARD_DRAG * Math.sqrt(rx * rx + ry * ry + rz * rz) * h;
        const g = f / (1 + f);
        let [vx, vy, vz] = [V[j]! + g * rx, V[j + 1]! + g * ry - GRAVITY * h, V[j + 2]! + g * rz];
        b.x = a.x + vx * h;
        b.y = a.y + vy * h;
        b.z = a.z + vz * h;
        const hit = way.hit(a, b);
        let down = false;
        if (hit) {
          const { normal: n, point: q } = hit;
          b.x = q.x + n.x * OFF;
          b.y = q.y + n.y * OFF;
          b.z = q.z + n.z * OFF;
          down = n.y > FLAT;
          const into = vx * n.x + vy * n.y + vz * n.z;
          const [ax, ay, az] = [vx - into * n.x, vy - into * n.y, vz - into * n.z];
          // Friction takes from its speed along the surface as much as the hit's push allows.
          const left = Math.max(0, 1 - (SHARDS.rub * (1 + SHARDS.bounce) * Math.abs(into)) / (Math.hypot(ax, ay, az) + 1e-6));
          vx = left * ax - SHARDS.bounce * into * n.x;
          vy = left * ay - SHARDS.bounce * into * n.y;
          vz = left * az - SHARDS.bounce * into * n.z;
          if (Math.abs(n.y) <= FLAT) {
            const flat = Math.hypot(n.x, n.z);
            W[o] = n.x / flat;
            W[o + 1] = n.z / flat;
            W[o + 2] = (q.x * n.x + q.z * n.z) / flat;
            W[o + 3] = 1;
          }
        }
        const ground = b.y <= REST_Y;
        if (ground) {
          const k = a.y > REST_Y ? (a.y - REST_Y) / (a.y - b.y) : 0;
          b.x = a.x + k * (b.x - a.x);
          b.y = REST_Y;
          b.z = a.z + k * (b.z - a.z);
        }
        this.stretch(i, t0, (b.x - a.x) / h, (b.y - a.y) / h, (b.z - a.z) / h, h);
        P[j] = b.x;
        P[j + 1] = b.y;
        P[j + 2] = b.z;
        V[j] = vx;
        V[j + 1] = vy;
        V[j + 2] = vz;
        if (down || ground) this.lie(i, down ? hit!.site : null);
        else if (b.y > maxY || Math.hypot(b.x - s.center.x, b.z - s.center.z) > FAR) {
          // Lofted into the storm or carried out of the scene.
          state[i] = FREE;
          this.info[4 * i] = 0;
        }
      }
    }
  }
}

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** Corners of a shard's outline (its two triangles share a side). */
const CORNERS = [0, 1, 2, 0, 2, 3];

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uFocal;
uniform float uMinDot;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform vec3 uGlass;
attribute vec4 aFrom;
attribute vec4 aAlong;
attribute vec4 aInfo;
varying vec3 vColor;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
float own(float k) { return fract(sin(aInfo.z * 317.17 + k * 78.233) * 43758.5453); }
void main() {
  float size = aInfo.x;
  bool lies = aInfo.w > 0.5;
  vec3 c = aFrom.xyz + aAlong.xyz * clamp(uTime - aFrom.w, 0.0, aAlong.w);
  vec4 mvPosition = viewMatrix * vec4(c, 1.0);

  // It turns about an axis of its own; lying, it is flat.
  vec3 axis = normalize(vec3(own(1.0), own(2.0), own(3.0)) - 0.5 + vec3(0.001));
  float turned = lies ? 0.0 : 6.283185 * own(4.0) + (6.0 + 22.0 * own(5.0)) * uTime;
  float cs = cos(turned), sn = sin(turned);
  mat3 K = mat3(0.0, axis.z, -axis.y, -axis.z, 0.0, axis.x, axis.y, -axis.x, 0.0);
  mat3 R = mat3(1.0) + sn * K + (1.0 - cs) * K * K;

  // Four uneven corners, long or stubby.
  float k = position.x;
  float a = (k + 0.7 * (own(10.0 + k) - 0.5)) * 1.570796 + 6.283185 * own(6.0);
  float r = size * mix(0.45, 1.0, own(20.0 + k));
  float stretch = mix(1.0, 1.8, own(7.0));
  vec2 flat2 = r * vec2(cos(a) * stretch, sin(a) / stretch);
  vec3 lying = vec3(flat2.x, 0.0, flat2.y);
  vec3 nrm = lies ? vec3(0.0, 1.0, 0.0) : R[1];

  // Seen small: a dot facing the camera that covers what the glass it stands for would (REND-32's rule; a turning
  // plate covers half its area).
  float s1 = 0.7071 * size * uFocal / max(-mvPosition.z, 0.01);
  float dot1 = max(s1, uMinDot);
  bool small = s1 < 2.0 * uMinDot;
  float keep = min(1.0, aInfo.y * s1 * s1 / (dot1 * dot1));
  if (small) mvPosition.xy += flat2 / size * 0.9 * dot1 * -mvPosition.z / uFocal;
  else mvPosition.xyz += (viewMatrix * vec4(lies ? lying : R * lying, 0.0)).xyz;
  gl_Position = projectionMatrix * mvPosition;
  if (size <= 0.0 || uTime < aFrom.w || own(8.0) >= keep) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  #include <logdepthbuf_vertex>

  // Pale where light comes through its broken edges and faces, and bright where it mirrors the sky or the sun.
  vec3 view = normalize(cameraPosition - c);
  if (dot(nrm, view) < 0.0) nrm = -nrm;
  vec3 irr = mix(uGround, uSky, 0.5 * nrm.y + 0.5) + abs(dot(nrm, uSunDir)) * uSun;
  vec3 m = reflect(-view, nrm);
  float fresnel = 0.08 + 0.92 * pow(1.0 - max(dot(nrm, view), 0.0), 5.0);
  vec3 mirrored = mix(uGround, uSky, smoothstep(-0.15, 0.25, m.y)) + 14.0 * uSun * pow(max(dot(m, uSunDir), 0.0), 24.0);
  // (Lying, what it lies on shows through, and what is over it shades it.)
  vColor = lies ? 0.6 * uGlass * irr * ${f(1 / Math.PI)} + 0.12 * mirrored : uGlass * irr * ${f(1 / Math.PI)} + fresnel * mirrored;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vColor;
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  gl_FragColor = vec4(vColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export interface ShardLayer {
  readonly mesh: THREE.Mesh;
  readonly field: ShardField;
  /** Release the glass of the windows that broke, then bring every shard to sim time `t` (time going back clears). */
  update(t: number, broken: readonly Breaking[], s: TornadoState, terrain: Terrain, cloudBase: number, way: Pick<ClearWay, "hit">): void;
  /** The camera, the drawing buffer's height (px) and its pixel ratio. */
  look(camera: THREE.PerspectiveCamera, bufferHeight: number, pixelRatio: number): void;
  setCap(cap: number): void;
}

export function createShardLayer(count: number): ShardLayer {
  const field = new ShardField(count);
  const geometry = new THREE.InstancedBufferGeometry();
  const corners = new Float32Array(CORNERS.length * 3);
  CORNERS.forEach((c, i) => (corners[3 * i] = c));
  geometry.setAttribute("position", new THREE.BufferAttribute(corners, 3));
  const [from, along, info] = [field.from, field.along, field.info].map((a) => new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage)) as [THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute, THREE.InstancedBufferAttribute];
  geometry.setAttribute("aFrom", from);
  geometry.setAttribute("aAlong", along);
  geometry.setAttribute("aInfo", info);
  geometry.instanceCount = 0;
  const L = SCENE_LIGHTS;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uFocal: { value: 1000 },
        uMinDot: { value: SHARDS.minDotCss },
        uSky: { value: new THREE.Color(L.sky).multiplyScalar(L.hemi) },
        uGround: { value: new THREE.Color(L.ground).multiplyScalar(L.hemi) },
        uSun: { value: new THREE.Color(L.sun).multiplyScalar(L.sunIntensity) },
        uSunDir: { value: new THREE.Vector3(...L.sunPos).normalize() },
        uGlass: { value: new THREE.Color(DEBRIS_COLORS.glass) },
      },
    ]),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    fog: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  let last = -Infinity;
  return {
    mesh,
    field,
    update(t, broken, s, terrain, cloudBase, way) {
      if (t < last) field.clear();
      const moved = t !== last;
      last = t;
      const steps = field.steps;
      field.release(broken, s, terrain);
      if (moved && field.inUse) field.update(t, s, terrain, way, 0.8 * cloudBase);
      material.uniforms.uTime!.value = t;
      geometry.instanceCount = field.inUse;
      // (REND-38: only when one took a step.)
      if (field.steps !== steps || broken.length) for (const a of [from, along, info]) markSlots(a, 0, field.inUse);
    },
    look(camera, bufferHeight, pixelRatio) {
      material.uniforms.uFocal!.value = (camera.projectionMatrix.elements[5]! * bufferHeight) / 2;
      material.uniforms.uMinDot!.value = SHARDS.minDotCss * pixelRatio;
    },
    setCap(cap) {
      field.limit = Math.max(1, Math.min(cap, field.count));
    },
  };
}
