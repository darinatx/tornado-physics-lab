/**
 * Power poles and their wires (Spec 23, REND-37): poles and cross-arms instanced, each wire a thin ribbon hung
 * in the vertex shader between what holds it. A wire whose pole is down runs to the ground and lies there.
 * Reads the sim's state only.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { POLE_COLORS, POLES } from "../config/poles";
import { upright } from "../core/trees/debris";
import { grown } from "../core/math/grow";
import type { PoleSpec } from "../core/poles/load";
import type { PoleStand } from "../sim/poles";
import type { BodyView } from "./bodyView";
import { FAR_SHAPES } from "../config/render";
import { CellDraws, inCells, makeRoom, roomier } from "./cellDraws";
import type { SlotReach } from "./cellDraws";
import { ChangedSlots } from "./uploads";

/** DI 24's DODs, in the trees' damage colors. */
export const POLE_DOD_COLORS = [0, 0xe9cf5b, 0xf08c3a, 0xe05a2e, 0xc42b3a] as const;

/** A broken arm hangs at this angle by its bolt; a conductor off its insulator lies this far under the arm (m). */
const HANGS = (62 * Math.PI) / 180;
const OFF_TIE = 0.55;
/** Share of a span over which a wire comes down from a pole that holds it to the ground. */
const DOWN_IN = 0.3;
const LIES = 0.04;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/** Where a pole stands or lies at a time: its foot, its turn (its own y along it, z along the arm). */
export interface PolePose {
  foot: THREE.Vector3;
  rot: THREE.Quaternion;
  /** Still on its way down. */
  falling: boolean;
}

/** How a pole stands turned about itself: its arm across its line, halfway between the two at a bend (0: a line along x). */
export function poleTurn(p: Pick<PoleSpec, "way">): number {
  return p.way ? Math.atan2(-(p.way[1] + p.way[3]), p.way[0] + p.way[2]) : 0;
}

/** `bodies`: those on their way between two states (REND-40). */
export function polePose(stand: PoleStand, i: number, time: number, bodies: BodyView<PoleStand> | null = null): PolePose {
  const p = stand.specs[i]!;
  const s = stand.states[i]!;
  const foot = new THREE.Vector3(p.x, 0, p.z);
  const rot = new THREE.Quaternion();
  // Tipping +y toward dir.
  const axis = new THREE.Vector3(Math.sin(s.leanDir), 0, -Math.cos(s.leanDir));
  const turn = poleTurn(p);
  if (s.dod < 4) {
    if (s.lean > 0) rot.setFromAxisAngle(axis, s.lean);
    return { foot, rot: turn ? rot.multiply(new THREE.Quaternion().setFromAxisAngle(Y, turn)) : rot, falling: false };
  }
  const t = Math.min(1, Math.max(0, (time - s.brokenAt) / POLES.hang));
  if (s.laid) {
    rot.setFromAxisAngle(axis, (Math.PI / 2) * t * t);
    const [x, y, z] = s.pos;
    foot.lerp(new THREE.Vector3(x, y, z), t);
  } else {
    const u = upright(s.leanDir);
    const b = bodies?.at(i) ?? [...s.pos, ...s.q];
    foot.set(b[0]!, b[1]!, b[2]!);
    rot.set(b[3]!, b[4]!, b[5]!, b[6]!).multiply(new THREE.Quaternion(u[0], u[1], u[2], u[3]).invert());
  }
  // As it comes down it turns about itself until its arm lies flat (the hinge's way, whichever end is nearer).
  let a = Math.atan2(axis.x, axis.z) - turn;
  while (a > Math.PI / 2) a -= Math.PI;
  while (a < -Math.PI / 2) a += Math.PI;
  rot.multiply(new THREE.Quaternion().setFromAxisAngle(Y, turn + a * t));
  return { foot, rot, falling: s.laid && t < 1 };
}

/** How far a ray (eye `o`, unit direction `d`) passes from a pole (m); `on` becomes the pole's nearest point. */
export function poleGap(o: THREE.Vector3, d: THREE.Vector3, foot: THREE.Vector3, top: THREE.Vector3, on: THREE.Vector3): number {
  // (Dead on, rounding can leave the square a hair below zero.)
  return Math.sqrt(Math.max(0, new THREE.Ray(o, d).distanceSqToSegment(foot, top, on)));
}

/** One wire of a span: its ends, and how it runs between them. */
export interface WireRun {
  a: THREE.Vector3;
  b: THREE.Vector3;
  /** Hung: how far its middle sags (m). Down: −1. */
  sag: number;
  /** Down: does each end still hang from a standing pole? */
  heldA: boolean;
  heldB: boolean;
}

const LOCAL = new THREE.Vector3();
/** Where wire w is fixed to pole i. */
function tied(stand: PoleStand, i: number, w: number, pose: PolePose): THREE.Vector3 {
  const s = stand.states[i]!;
  const c = POLES.wires[w]!;
  let y: number = c.y;
  let off: number = c.off;
  if (c.arm && s.dod >= 2) [y, off] = [POLES.dropped, off * 0.3];
  else if (s.dod === 1 && w === stand.specs[i]!.loose) y -= OFF_TIE;
  return LOCAL.set(0, y, off).applyQuaternion(pose.rot).add(pose.foot).clone();
}

/** Wire w from pole i to the next, or null at a line's end. */
export function wireRun(stand: PoleStand, i: number, w: number, time: number, bodies: BodyView<PoleStand> | null = null): WireRun | null {
  const j = stand.next(i);
  if (j < 0) return null;
  const a = tied(stand, i, w, polePose(stand, i, time, bodies));
  const b = tied(stand, j, w, polePose(stand, j, time, bodies));
  if (stand.spans[i] === 0) return { a, b, sag: POLES.sag * Math.hypot(b.x - a.x, b.z - a.z), heldA: true, heldB: true };
  const [heldA, heldB] = [stand.stands(i), stand.stands(j)];
  // Lying wires a little apart.
  const aside = (w - 2.5) * 0.35;
  const w4 = stand.specs[i]!.way;
  const [nx, nz] = w4 ? [-w4[3] * aside, w4[2] * aside] : [0, aside];
  if (!heldA) a.set(a.x + nx, LIES, a.z + nz);
  if (!heldB) b.set(b.x + nx, LIES, b.z + nz);
  return { a, b, sag: -1, heldA, heldB };
}

/** A pole's guy: gone once the pole breaks. */
export function guyRun(stand: PoleStand, i: number, time: number, bodies: BodyView<PoleStand> | null = null): WireRun | null {
  const { stay } = stand.specs[i]!;
  if (!stay || stay.brace || stand.states[i]!.dod >= 4) return null;
  const pose = polePose(stand, i, time, bodies);
  return { a: new THREE.Vector3(0, POLES.guy.y, 0).applyQuaternion(pose.rot).add(pose.foot), b: new THREE.Vector3(stay.x, 0, stay.z), sag: 0, heldA: true, heldB: true };
}

/** The wire at share t of its way: what the vertex shader draws. */
export function wireAt(r: WireRun, t: number): THREE.Vector3 {
  const p = r.a.clone().lerp(r.b, t);
  if (r.sag >= 0) p.y -= 4 * r.sag * t * (1 - t);
  else {
    const f = (u: number) => Math.max(0, 1 - u / DOWN_IN) ** 2;
    p.y = Math.max(LIES, (r.heldA ? r.a.y * f(t) : 0) + (r.heldB ? r.b.y * f(1 - t) : 0));
  }
  return p;
}

/** Steps along a wire. */
const STEPS = 10;
/** A wire is drawn 1.2 pixels wide at least, and as faint as what it covers of that; under this share it isn't there at all. */
const [WIRE_WIDE, WIRE_BOLD, WIRE_LEAST] = [1.2, 1.6, 0.03];
const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
attribute vec3 aA;
attribute vec3 aB;
/** sag (< 0: down), diameter, and whether each end is held */
attribute vec4 aW;
uniform float uHalfH;
varying float vShare;
vec3 at(float t) {
  vec3 p = mix(aA, aB, t);
  if (aW.x >= 0.0) p.y -= 4.0 * aW.x * t * (1.0 - t);
  else {
    float f = max(0.0, 1.0 - t / ${DOWN_IN.toFixed(3)});
    float g = max(0.0, 1.0 - (1.0 - t) / ${DOWN_IN.toFixed(3)});
    p.y = max(${LIES.toFixed(3)}, aW.z * aA.y * f * f + aW.w * aB.y * g * g);
  }
  return p;
}
void main() {
  float t = position.x;
  vec4 mvPosition = viewMatrix * vec4(at(t), 1.0);
  vec4 n = viewMatrix * vec4(at(t + (t > 0.5 ? -0.05 : 0.05)), 1.0);
  vec3 along = (n.xyz - mvPosition.xyz) * (t > 0.5 ? -1.0 : 1.0);
  vec3 side = normalize(cross(along, mvPosition.xyz));
  // At least a pixel wide, and then as faint as the share of it the wire covers.
  float px = -mvPosition.z / (projectionMatrix[1][1] * uHalfH);
  float width = max(aW.y, ${WIRE_WIDE.toFixed(1)} * px);
  vShare = clamp(${WIRE_BOLD.toFixed(1)} * aW.y / width, 0.0, 1.0);
  mvPosition.xyz += side * position.y * width;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}`;
const FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
varying float vShare;
void main() {
  #include <logdepthbuf_fragment>
  if (vShare < ${WIRE_LEAST.toFixed(2)}) discard;
  gl_FragColor = vec4(uColor, vShare);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface PoleLayer {
  readonly group: THREE.Group;
  sync(stand: PoleStand | null, time: number, damageColors: boolean, bufferHeight: number, bodies?: BodyView<PoleStand> | null): void;
  /** Draw those in view only (REND-51), and what of them can be seen from there (REND-55; `far`: Eye.far); until then all are drawn. */
  show(frustum: THREE.Frustum, far?: number): void;
}

/** What a pole's simple shape leaves out: its insulators, and how far four sides are from eight (m). */
const LEFT_OUT = 0.2;
/** The shapes; `far`: those of a pole and an arm seen from afar (REND-55). */
function shapes(): { pole: THREE.BufferGeometry; arm: THREE.BufferGeometry; far: { pole: THREE.BufferGeometry; arm: THREE.BufferGeometry } } {
  const paint = (g: THREE.BufferGeometry, hex: number) => {
    const c = new THREE.Color(hex);
    const n = g.attributes.position!.count;
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const insulator = (x: number, y: number, z: number) => paint(new THREE.CylinderGeometry(0.045, 0.07, 0.2, 6).translate(x, y, z), POLE_COLORS.insulator);
  // One pole 1 m across at the ground; the top's share of it is the same for both classes within 1%.
  const taper = POLES.girth[5].top / ((POLES.girth[5].ground[0] + POLES.girth[5].ground[1]) / 2);
  const pole = mergeGeometries([paint(new THREE.CylinderGeometry(taper / 2, 0.5, POLES.height, 8, 1).translate(0, POLES.height / 2, 0), 0xffffff)])!;
  // The arm about its bolt: the beam, two braces, two insulators, and the pole-top one drawn with it.
  const { length, depth, y } = POLES.arm;
  const brace = (s: number) => paint(new THREE.BoxGeometry(0.03, 0.95, 0.04).rotateX(s * 0.95).translate(0.13, -0.28, s * 0.4), POLE_COLORS.insulator);
  const beam = paint(new THREE.BoxGeometry(depth * 0.85, depth, length).translate(0.14, 0, 0), POLE_COLORS.arm);
  const arm = mergeGeometries([
    beam,
    brace(1),
    brace(-1),
    insulator(0.14, POLES.wires[0].y - y - 0.02, POLES.wires[0].off),
    insulator(0.14, POLES.wires[2].y - y - 0.02, POLES.wires[2].off),
  ])!;
  // (Four sides as wide on average as the eight.)
  const four = paint(new THREE.CylinderGeometry((1.08 * taper) / 2, 1.08 * 0.5, POLES.height, 4, 1, true).translate(0, POLES.height / 2, 0), 0xffffff);
  return { pole, arm, far: { pole: four, arm: beam } };
}

export function createPoleLayer(): PoleLayer {
  const group = new THREE.Group();
  /** Ribbons a pole: the wires to the next one, and its guy. */
  const W = POLES.wires.length + 1;
  const wireMat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: new THREE.Color(POLE_COLORS.wire) }, uHalfH: { value: 500 } }]),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  /** The poles that have a brace. */
  let braces = new Map<number, number>();
  /** Poles that have their slots. */
  let known = 0;
  let parts: { pole: THREE.InstancedMesh; arm: THREE.InstancedMesh; brace: THREE.InstancedMesh; wires: THREE.Mesh<THREE.InstancedBufferGeometry>; a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; w: THREE.InstancedBufferAttribute } | null = null;
  /** Each pole's slot, in the order of the cells, and what draws them by cells. */
  let slot = new Uint32Array(0);
  let cells: CellDraws[] = [];
  let last: PoleStand | null = null;
  let lastVersion = -1;
  let lastColors: boolean | null = null;
  const falling = new Set<number>();
  /** The poles and the wires written since the last upload (REND-38). */
  const poleSlots = new ChangedSlots();
  const wireSlots = new ChangedSlots();
  const braceSlots = new ChangedSlots();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const off = new THREE.Vector3();
  const size = new THREE.Vector3();
  const c = new THREE.Color();

  function clear(): void {
    for (const o of cells) o.dispose(true);
    if (parts) for (const o of [parts.pole, parts.arm, parts.brace]) (o.material as THREE.Material).dispose();
    parts = null;
    cells = [];
    falling.clear();
  }

  function build(stand: PoleStand): void {
    clear();
    const n = stand.specs.length;
    const g = shapes();
    braces = new Map();
    known = 0;
    const mk = (name: string, geo: THREE.BufferGeometry, n = stand.specs.length) => {
      const o = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), Math.max(n, 1));
      o.name = name;
      o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      o.frustumCulled = false;
      o.count = 0;
      group.add(o);
      return o;
    };
    const geo = new THREE.InstancedBufferGeometry();
    const pos: number[] = [];
    const idx: number[] = [];
    for (let k = 0; k <= STEPS; k++) pos.push(k / STEPS, 0.5, 0, k / STEPS, -0.5, 0);
    for (let k = 0; k < STEPS; k++) idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const attr = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(Math.max(n * W, 1) * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    const [a, b, w] = [attr(3), attr(3), attr(4)];
    geo.setAttribute("aA", a);
    geo.setAttribute("aB", b);
    geo.setAttribute("aW", w);
    geo.instanceCount = 0;
    const wires: THREE.Mesh<THREE.InstancedBufferGeometry> = new THREE.Mesh(geo, wireMat);
    wires.name = "wires";
    wires.frustumCulled = false;
    group.add(wires);
    parts = { pole: mk("pole", g.pole), arm: mk("arm", g.arm), brace: mk("brace", g.pole.clone(), stand.specs.filter((p) => p.stay?.brace).length), wires, a, b, w };
    slot = new Uint32Array(0);
    // A wire is within the box of its two ends, and hangs by its sag below it at most.
    const reach: SlotReach = (s, point) => {
      const { a, b, w } = parts!;
      if (!(w.getY(s) > 0)) return;
      point(a.getX(s), a.getY(s) - w.getX(s) - 0.1, a.getZ(s));
      point(a.getX(s), a.getY(s) + 0.1, a.getZ(s));
      point(b.getX(s), b.getY(s) - w.getX(s) - 0.1, b.getZ(s));
      point(b.getX(s), b.getY(s) + 0.1, b.getZ(s));
    };
    // (From where the thickest wire is too faint to be drawn, they needn't be sent through the graphics card to find that out.)
    const thickest = Math.max(POLES.guy.d, ...POLES.wires.map((w) => w.d));
    const gone = (FAR_SHAPES.pixels * WIRE_BOLD * thickest) / (WIRE_LEAST * WIRE_WIDE);
    cells = [
      new CellDraws(parts.pole, [0], null, { shape: g.far.pole, size: LEFT_OUT }),
      new CellDraws(parts.arm, [0], null, { shape: g.far.arm, size: LEFT_OUT }),
      new CellDraws(parts.brace, [0]),
      new CellDraws(wires, [0], reach, { shape: null, size: gone }),
    ];
    extend(stand);
  }

  /** The poles from number `known` on get their slots: all at first, later those of a generated town's tiles that joined. */
  function extend(stand: PoleStand): void {
    const n = stand.specs.length;
    const P = parts!;
    const [pole, arm, brace, wires] = cells;
    slot = grown(slot, n);
    const { order, from } = inCells(n - known, (i) => stand.specs[known + i]!);
    order.forEach((o, r) => (slot[known + o] = known + r));
    for (let i = known; i < n; i++) if (stand.specs[i]!.stay?.brace) braces.set(i, braces.size);
    makeRoom(P.pole, n, pole);
    makeRoom(P.arm, n, arm);
    makeRoom(P.brace, braces.size, brace);
    if (n * W > P.a.count) {
      wires!.regrown();
      [P.a, P.b, P.w] = [roomier(P.a, n * W), roomier(P.b, n * W), roomier(P.w, n * W)];
      const { geometry } = P.wires;
      geometry.setAttribute("aA", P.a);
      geometry.setAttribute("aB", P.b);
      geometry.setAttribute("aW", P.w);
    }
    P.pole.count = P.arm.count = n;
    P.brace.count = braces.size;
    P.wires.geometry.instanceCount = n * W;
    const starts = from.map((r) => known + r);
    pole!.add(starts);
    arm!.add(starts);
    wires!.add(starts.map((r) => r * W));
    known = n;
  }

  return {
    group,
    sync(stand, time, damageColors, bufferHeight, bodies = null) {
      if (!stand) {
        if (last) clear();
        last = null;
        return;
      }
      wireMat.uniforms.uHalfH!.value = bufferHeight / 2;
      const all = stand !== last || damageColors !== lastColors;
      if (stand !== last) build(stand);
      const had = known;
      if (stand.specs.length > had) extend(stand);
      if (!all && known === had && stand.version === lastVersion && !falling.size && !bodies?.moving.size) return;
      const changed = new Set(stand.takeViewChanges());
      for (const i of falling) changed.add(i);
      if (bodies) for (const i of bodies.moving) changed.add(i);
      for (let i = all ? 0 : had; i < known; i++) changed.add(i);
      last = stand;
      lastVersion = stand.version;
      lastColors = damageColors;
      const P = parts!;
      const spans = new Set<number>();
      for (const i of changed) {
        const p = stand.specs[i]!;
        const s = stand.states[i]!;
        const pose = polePose(stand, i, time, bodies);
        if (pose.falling) falling.add(i);
        else falling.delete(i);
        P.pole.setMatrixAt(slot[i]!, m.compose(pose.foot, pose.rot, size.set(p.ground / Math.PI, 1, p.ground / Math.PI)));
        off.set(0, POLES.arm.y, 0).applyQuaternion(pose.rot).add(pose.foot);
        q.copy(pose.rot);
        if (s.dod >= 2 && s.dod < 4) q.multiply(new THREE.Quaternion().setFromAxisAngle(X, HANGS * (p.loose ? 1 : -1)));
        P.arm.setMatrixAt(slot[i]!, m.compose(off, q, size.set(1, 1, 1)));
        // A brace pole leans on it while it stands, and lies where it stood once it has gone.
        const { stay } = p;
        if (stay?.brace) {
          const k = braces.get(i)!;
          const to = new THREE.Vector3(p.x - stay.x, s.dod < 4 ? POLES.guy.y : 0.3, p.z - stay.z);
          const l = to.length();
          P.brace.setMatrixAt(k, m.compose(off.set(stay.x, 0, stay.z), q.setFromUnitVectors(Y, to.divideScalar(l)), size.set(p.ground / Math.PI, (s.dod < 4 ? l : Math.hypot(POLES.guy.y, POLES.guy.brace)) / POLES.height, p.ground / Math.PI)));
          P.brace.setColorAt(k, c.setHex(POLE_COLORS.pole));
          braceSlots.add(k);
        }
        const dc = damageColors && s.dod > 0;
        P.pole.setColorAt(slot[i]!, c.setHex(dc ? POLE_DOD_COLORS[s.dod]! : POLE_COLORS.pole));
        P.arm.setColorAt(slot[i]!, c.setHex(dc ? POLE_DOD_COLORS[s.dod]! : 0xffffff));
        poleSlots.add(slot[i]!);
        spans.add(i);
        if (stand.next(i, -1) >= 0) spans.add(i - 1);
      }
      for (const i of spans) {
        wireSlots.add(slot[i]! * W, W);
        for (let k = 0; k < W; k++) {
          const guy = k === W - 1;
          const r = guy ? guyRun(stand, i, time, bodies) : wireRun(stand, i, k, time, bodies);
          const n = slot[i]! * W + k;
          if (!r) {
            P.w.setXYZW(n, 0, 0, 0, 0);
            continue;
          }
          P.a.setXYZ(n, r.a.x, r.a.y, r.a.z);
          P.b.setXYZ(n, r.b.x, r.b.y, r.b.z);
          P.w.setXYZW(n, r.sag, guy ? POLES.guy.d : POLES.wires[k]!.d, r.heldA ? 1 : 0, r.heldB ? 1 : 0);
        }
      }
      const sent = poleSlots.mark(P.pole.instanceMatrix, P.arm.instanceMatrix, P.pole.instanceColor, P.arm.instanceColor);
      const [pole, arm, brace, wires] = cells;
      pole!.wrote(sent);
      arm!.wrote(sent);
      brace!.wrote(braceSlots.mark(P.brace.instanceMatrix, P.brace.instanceColor));
      wires!.wrote(wireSlots.mark(P.a, P.b, P.w));
    },
    show(frustum, far) {
      for (const o of cells) o.show(frustum, far);
    },
  };
}
