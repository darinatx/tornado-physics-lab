/**
 * Parked and thrown vehicles (Spec 23, REND-36): one shape per kind, instanced, painted per vehicle. Those
 * near the camera are drawn in full (wheels, windows, lights), the rest as a body and a cabin. Each is drawn
 * at its own pose, so a car in a garage shows once the garage is open. One that was hit (VEH-09) is drawn, near
 * the camera, by a finer mesh that the vertex shader pushes in where the hits were. Reads the sim's state only.
 */
import * as THREE from "three";
import { VEHICLES } from "../config/vehicles";
import type { VehicleKind } from "../config/vehicles";
import { brokenWindows } from "../core/vehicles/crush";
import { vehicleFate } from "../sim/vehicles";
import type { VehicleFate, VehicleYard } from "../sim/vehicles";
import type { BodyView } from "./bodyView";
import { CellDraws, inCells, makeRoom, roomier } from "./cellDraws";
import { grown } from "../core/math/grow";
import { ChangedSlots } from "./uploads";

/** With damage colors on: what became of it. */
export const FATE_COLORS: Record<Exclude<VehicleFate, "parked">, number> = { shifted: 0xe9cf5b, moved: 0xf08c3a, tipped: 0xc42b3a, lofted: 0x7d2a8c };

const GLASS = 0x1d252c;
const TIRE = 0x17181a;
const HUB = 0x9a9ea2;
const UNDER = 0x26282a;
const LAMP = 0xf2efe2;
const TAIL = 0x9c1b17;
const STEEL = 0x77797a;
const BLACK = 0x1a1a1a;
/** Painted with the vehicle's own color. */
const PAINT = -1;

type P3 = readonly [number, number, number];

/** What a triangle is, for the damaged shape: window n is n + 1 (`brokenWindows`' order), with where on it each corner is. */
const PLAIN = 0;
const WHEEL = -1;
const LIGHT = -2;
const [WINDSHIELD, REAR] = [1, 2];
type On = readonly [tag: number, u: number, v: number];
const WHEELS: readonly [On, On, On] = [[WHEEL, 0, 0], [WHEEL, 0, 0], [WHEEL, 0, 0]];
const mid = <T extends readonly number[]>(a: T, b: T): T => a.map((x, k) => (x + b[k]!) / 2) as unknown as T;

/** Triangles in the vehicle's frame (x to the nose, y up from the ground, z to its right). */
class Shape {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly paint: number[] = [];
  private readonly on: number[] = [];
  private readonly c = new THREE.Color();

  /** `edge`: cut into pieces no longer than this (m); wheels stay as they are. */
  constructor(private readonly edge = Infinity) {}

  tri(a: P3, b: P3, c: P3, color: number, on: readonly [On, On, On] = [[PLAIN, 0, 0], [PLAIN, 0, 0], [PLAIN, 0, 0]]): void {
    // (Every edge is cut in its middle, whichever triangle it is seen from: no gaps open when the shape bends.)
    const [ab, bc, ca] = [Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]), Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2])];
    const long = Math.max(ab, bc, ca);
    if (long > this.edge && on[0][0] !== WHEEL) {
      if (long !== ab && long === bc) return this.tri(b, c, a, color, [on[1], on[2], on[0]]);
      if (long !== ab) return this.tri(c, a, b, color, [on[2], on[0], on[1]]);
      const [m, o] = [mid(a, b), mid(on[0], on[1])];
      this.tri(a, m, c, color, [on[0], o, on[2]]);
      this.tri(m, b, c, color, [o, on[1], on[2]]);
      return;
    }
    this.c.setHex(color === PAINT ? 0xffffff : color);
    for (const [k, p] of [a, b, c].entries()) {
      this.pos.push(...p);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.paint.push(color === PAINT ? 1 : 0);
      this.on.push(...on[k]!);
    }
  }
  quad(a: P3, b: P3, c: P3, d: P3, color: number, tag = PLAIN): void {
    this.tri(a, b, c, color, [[tag, 0, 0], [tag, 1, 0], [tag, 1, 1]]);
    this.tri(a, c, d, color, [[tag, 0, 0], [tag, 1, 1], [tag, 0, 1]]);
  }
  /** A side view (x, y, half-width there; counterclockwise from +z) from side to side. `edges`: each edge's
   *  color, from its first point; null: open. `tags`: which of them are windows. */
  hull(outline: readonly (readonly [number, number, number])[], side: number, edges: number | readonly (number | null)[], tags: readonly number[] = []): void {
    const n = outline.length;
    const flat = outline.map(([x, y]) => new THREE.Vector2(x, y));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, []) as [number, number, number][]) {
      const at = (k: number, s: number): P3 => [outline[k]![0], outline[k]![1], s * outline[k]![2]];
      this.tri(at(a, 1), at(b, 1), at(c, 1), side);
      this.tri(at(a, -1), at(c, -1), at(b, -1), side);
    }
    for (let k = 0; k < n; k++) {
      const e = typeof edges === "number" ? edges : edges[k]!;
      if (e === null) continue;
      const [x0, y0, w0] = outline[k]!;
      const [x1, y1, w1] = outline[(k + 1) % n]!;
      // (A window's quad starts at its foot.)
      if (tags[k] && y1 < y0) this.quad([x1, y1, -w1], [x1, y1, w1], [x0, y0, w0], [x0, y0, -w0], e, tags[k]);
      else this.quad([x0, y0, w0], [x0, y0, -w0], [x1, y1, -w1], [x1, y1, w1], e, tags[k]);
    }
  }
  /** Both sides' pane: corners (x, y, half-width) counterclockwise from +z, just off the body (farther off one that can
   *  bend). `right`, `left`: which windows they are. */
  panes(corners: readonly (readonly [number, number, number])[], color: number, right = PLAIN, left = PLAIN): void {
    const off = this.edge < Infinity ? 0.03 : 0.012;
    const [a, b, c, d] = corners.map(([x, y, w]) => [x, y, w + off] as const) as [P3, P3, P3, P3];
    const m = ([x, y, z]: P3): P3 => [x, y, -z];
    this.quad(a, b, c, d, color, right);
    this.quad(m(b), m(a), m(d), m(c), color, left);
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, tag = PLAIN): void {
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, tag);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, tag);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color, tag);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, tag);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, tag);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, tag);
  }
  /** A wheel at x, its outer face at ±z. */
  wheels(x: number, r: number, z: number, width: number, sides = 10): void {
    for (const s of [1, -1]) {
      const at = (k: number, zz: number, rr = r): P3 => [x + rr * Math.cos((2 * Math.PI * k) / sides), r + rr * Math.sin((2 * Math.PI * k) / sides), s * zz];
      for (let k = 0; k < sides; k++) {
        const out: [P3, P3, P3] = [at(0, z, 0), at(k, z), at(k + 1, z)];
        const hub: [P3, P3, P3] = [at(0, z + 0.01, 0), at(k, z + 0.01, 0.58 * r), at(k + 1, z + 0.01, 0.58 * r)];
        const back: [P3, P3, P3] = [at(0, z - width, 0), at(k + 1, z - width), at(k, z - width)];
        for (const [t, c] of [[out, TIRE], [hub, HUB], [back, TIRE]] as const) this.tri(t[0], s > 0 ? t[1] : t[2], s > 0 ? t[2] : t[1], c, WHEELS);
        const [a, b, c, d] = [at(k, z), at(k, z - width), at(k + 1, z - width), at(k + 1, z)];
        s > 0 ? this.quad(a, b, c, d, TIRE, WHEEL) : this.quad(d, c, b, a, TIRE, WHEEL);
      }
    }
  }
  get triangles(): number {
    return this.pos.length / 9;
  }
  /** Its middle at the origin, as the sim's pose is. */
  geometry(height: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("aPaint", new THREE.Float32BufferAttribute(this.paint, 1));
    if (this.edge < Infinity) g.setAttribute("aOn", new THREE.Float32BufferAttribute(this.on, 3));
    g.translate(0, -height / 2, 0);
    g.computeVertexNormals();
    return g;
  }
}

/** A car's side view: the sills, bumpers, hood and cabin (x along it as shares of its length from the
 *  middle, y as shares of its height). */
interface CarLook {
  /** Ground clearance, bumper top, hood's back edge, belt line. */
  sill: number;
  nose: number;
  belt: number;
  /** x of: the hood's back, the windshield's top, the rear window's top and foot, the trunk's end. */
  cowl: number;
  front: number;
  back: number;
  foot: number;
  tail: number;
  /** Height at the tail; the roof's half-width share. */
  deck: number;
  roof: number;
  wheel: number;
  /** Side windows between these x shares. */
  panes: readonly (readonly [number, number])[];
}
const CARS: Partial<Record<VehicleKind, CarLook>> = {
  sedan: { sill: 0.14, nose: 0.47, belt: 0.64, cowl: 0.2, front: 0.05, back: -0.2, foot: -0.34, tail: -0.5, deck: 0.62, roof: 0.74, wheel: 0.32, panes: [[-0.24, -0.075], [-0.06, 0.12]] },
  suv: { sill: 0.17, nose: 0.52, belt: 0.61, cowl: 0.23, front: 0.11, back: -0.42, foot: -0.48, tail: -0.5, deck: 0.58, roof: 0.8, wheel: 0.37, panes: [[-0.44, -0.27], [-0.25, -0.07], [-0.05, 0.15]] },
  van: { sill: 0.13, nose: 0.46, belt: 0.56, cowl: 0.31, front: 0.13, back: -0.43, foot: -0.485, tail: -0.5, deck: 0.54, roof: 0.82, wheel: 0.34, panes: [[-0.45, -0.25], [-0.23, -0.04], [-0.02, 0.21]] },
  pickup: { sill: 0.2, nose: 0.55, belt: 0.62, cowl: 0.22, front: 0.12, back: -0.09, foot: -0.12, tail: -0.5, deck: 0.62, roof: 0.8, wheel: 0.39, panes: [[-0.1, 0.02], [0.035, 0.16]] },
};

function car(kind: VehicleKind, k: CarLook, full: boolean, s: Shape): Shape {
  const { length: L, width: W, height: H, wheelbase, track } = VEHICLES[kind];
  const w = W / 2;
  const [X, Y] = [(u: number) => u * L, (u: number) => u * H];
  const pickup = kind === "pickup";
  // The lower body.
  const low: [number, number, number][] = [
    [X(-0.49), Y(k.sill), w * 0.92],
    [X(0.47), Y(k.sill), w * 0.92],
    [X(0.5), Y(k.sill + 0.12), w * 0.94],
    [X(0.485), Y(k.nose), w * 0.95],
    [X(k.cowl), Y(k.belt), w],
    [X(k.foot), Y(k.belt), w],
    [X(k.tail + 0.01), Y(k.deck), w * 0.97],
    [X(k.tail), Y(k.sill + 0.14), w * 0.95],
  ];
  s.hull(low, PAINT, [UNDER, PAINT, PAINT, PAINT, PAINT, pickup ? BLACK : PAINT, PAINT, PAINT]);
  // The cabin: glass in front and behind, painted posts and roof, panes on its sides.
  const r = w * k.roof;
  const cabin: [number, number, number][] = [
    [X(k.foot), Y(k.belt), w * 0.97],
    [X(k.cowl), Y(k.belt), w * 0.97],
    [X(k.front), H, r],
    [X(k.back), H, r],
  ];
  s.hull(cabin, full ? PAINT : GLASS, [null, GLASS, PAINT, GLASS], [PLAIN, WINDSHIELD, PLAIN, REAR]);
  if (!full) return s;
  const top = 0.9;
  const side = (y: number) => w * 0.97 + (r - w * 0.97) * ((y - k.belt) / (1 - k.belt));
  // How far the windshield and the rear window lean in at height y (shares).
  const lean = (y: number) => (y - k.belt) / (1 - k.belt);
  for (const [n, [a, b]] of k.panes.entries()) {
    const y0 = k.belt + 0.03;
    const y1 = k.belt + (1 - k.belt) * top - 0.02;
    const clampX = (x: number, y: number) => Math.min(Math.max(x, k.foot + (k.back - k.foot) * lean(y) + 0.015), k.cowl + (k.front - k.cowl) * lean(y) - 0.015);
    s.panes([[X(clampX(a, y0)), Y(y0), side(y0)], [X(clampX(b, y0)), Y(y0), side(y0)], [X(clampX(b, y1)), Y(y1), side(y1)], [X(clampX(a, y1)), Y(y1), side(y1)]], GLASS, REAR + 1 + n, REAR + 1 + k.panes.length + n);
  }
  if (pickup) {
    // The bed: walls over its dark floor, and the tailgate.
    for (const z of [w - 0.05, -w + 0.05]) s.box(X(-0.5), X(k.foot), Y(k.deck), Y(k.deck + 0.09), z - 0.05, z + 0.05, PAINT);
    s.box(X(-0.5), X(-0.488), Y(k.deck), Y(k.deck + 0.09), -w + 0.1, w - 0.1, PAINT);
  }
  // Lamps, the grille and bumpers.
  for (const z of [1, -1]) {
    s.box(X(0.47), X(0.497), Y(k.nose - 0.12), Y(k.nose - 0.03), z * w * 0.72 - 0.16, z * w * 0.72 + 0.16, LAMP, LIGHT);
    s.box(X(-0.502), X(-0.48), Y(k.deck - 0.17), Y(k.deck - 0.05), z * w * 0.76 - 0.13, z * w * 0.76 + 0.13, TAIL, LIGHT);
  }
  s.box(X(0.47), X(0.499), Y(k.sill + 0.06), Y(k.nose - 0.13), -w * 0.5, w * 0.5, BLACK);
  const rr = k.wheel;
  for (const x of [wheelbase / 2, -wheelbase / 2]) s.wheels(x, rr, track / 2 + 0.125, 0.22);
  return s;
}

function bus(full: boolean, s: Shape): Shape {
  const { length: L, width: W, height: H, wheelbase, track } = VEHICLES.bus;
  const w = W / 2;
  const nose = L / 2;
  const cab = nose - 1.35;
  s.hull([[-L / 2, 0.55, w], [cab, 0.55, w], [cab, H - 0.25, w], [cab - 0.35, H, w * 0.86], [-L / 2 + 0.25, H, w * 0.86], [-L / 2, H - 0.25, w]], PAINT, [UNDER, PAINT, PAINT, PAINT, PAINT, PAINT]);
  s.hull([[cab, 0.5, w * 0.8], [nose, 0.5, w * 0.8], [nose, 1.45, w * 0.76], [cab, 1.75, w * 0.8]], PAINT, [UNDER, PAINT, PAINT, null]);
  // Its windows in a band.
  const [y0, y1] = [1.75, 2.45];
  if (!full) {
    s.panes([[-L / 2 + 0.4, y0, w], [cab - 0.3, y0, w], [cab - 0.3, y1, w], [-L / 2 + 0.4, y1, w]], GLASS);
    s.box(cab, cab + 0.02, 1.75, 2.75, -w * 0.85, w * 0.85, GLASS);
    return s;
  }
  const n = 11;
  const pitch = (cab - 0.3 + L / 2 - 0.4) / n;
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + 0.4 + i * pitch;
    s.panes([[x + 0.05, y0, w], [x + pitch - 0.05, y0, w], [x + pitch - 0.05, y1, w], [x + 0.05, y1, w]], GLASS, REAR + 1 + i, REAR + 1 + n + i);
  }
  for (const y of [0.95, 1.3, 1.62]) s.panes([[-L / 2, y, w], [cab, y, w], [cab, y + 0.06, w], [-L / 2, y + 0.06, w]], BLACK);
  s.box(cab, cab + 0.02, 1.75, 2.75, -w * 0.85, w * 0.85, GLASS, WINDSHIELD);
  s.box(-L / 2 - 0.02, -L / 2, 1.75, 2.5, -w * 0.7, w * 0.7, GLASS, REAR);
  s.box(nose, nose + 0.1, 0.45, 0.7, -w * 0.85, w * 0.85, BLACK);
  s.box(nose, nose + 0.02, 0.8, 1.35, -w * 0.4, w * 0.4, BLACK);
  s.box(-L / 2 - 0.1, -L / 2, 0.45, 0.7, -w, w, BLACK);
  for (const z of [1, -1]) {
    s.box(nose, nose + 0.03, 0.95, 1.2, z * w * 0.6 - 0.12, z * w * 0.6 + 0.12, LAMP, LIGHT);
    s.box(-L / 2 - 0.03, -L / 2, 1.2, 1.4, z * w * 0.8 - 0.1, z * w * 0.8 + 0.1, TAIL, LIGHT);
  }
  for (const x of [cab + 0.35, cab + 0.35 - wheelbase]) s.wheels(x, 0.5, track / 2 + 0.17, 0.3);
  return s;
}

function trailer(full: boolean, s: Shape): Shape {
  const { length: L, width: W, height: H, track } = VEHICLES.trailer;
  const w = W / 2;
  s.box(-L / 2, L / 2, 1.2, H, -w, w, PAINT);
  if (!full) {
    s.box(-L / 2 + 0.6, -L / 2 + 3.4, 0, 1.2, -w * 0.9, w * 0.9, TIRE);
    return s;
  }
  // Rails, the rear doors, the underride bar, the landing legs and the tandem.
  for (const y of [1.2, H - 0.12]) s.panes([[-L / 2, y, w], [L / 2, y, w], [L / 2, y + 0.12, w], [-L / 2, y + 0.12, w]], STEEL);
  s.box(-L / 2 - 0.02, -L / 2, 1.3, H - 0.1, -0.02, 0.02, STEEL);
  s.box(-L / 2 - 0.02, -L / 2 + 0.08, 0.55, 0.68, -w, w, STEEL);
  for (const z of [0.7, -0.7]) {
    s.box(-L / 2, -L / 2 + 0.08, 0.6, 1.2, z - 0.05, z + 0.05, STEEL);
    s.box(L / 2 - 2.9, L / 2 - 2.78, 0, 1.2, z - 0.06, z + 0.06, STEEL);
    s.box(L / 2 - 3, L / 2 - 2.68, 0, 0.06, z - 0.16, z + 0.16, STEEL);
  }
  for (const z of [1, -1]) s.box(-L / 2 - 0.03, -L / 2, 1.22, 1.32, z * w * 0.85 - 0.1, z * w * 0.85 + 0.1, TAIL, LIGHT);
  s.box(-L / 2 + 0.9, -L / 2 + 3.3, 0.85, 1.2, -0.5, 0.5, UNDER);
  for (const x of [-L / 2 + 1.35, -L / 2 + 2.6]) s.wheels(x, 0.5, track / 2 + 0.2, 0.5);
  return s;
}

/** A kind's shape, in full or as seen from afar. */
export function vehicleShape(kind: VehicleKind, full: boolean, edge = Infinity): Shape {
  const s = new Shape(edge);
  return kind === "bus" ? bus(full, s) : kind === "trailer" ? trailer(full, s) : car(kind, CARS[kind]!, full, s);
}

/** The damaged shape's longest edge (m). */
export const HURT_EDGE: Record<VehicleKind, number> = { sedan: 0.6, suv: 0.6, pickup: 0.6, van: 0.6, bus: 1.2, trailer: 1.8 };
/** Numbers a damaged vehicle: how far in and where along its front, rear, left and right (4 + 4); the roof's; its
 *  broken windows; a number of its own. */
const HURT = 12;

/** The dents (VEH-09): each side goes in most where the hits were and less away from it, what is behind it with it, creased
 *  by how deep it is. `vHurt`: how much there, whether its window is broken, and the vehicle's own number. Every vertex by where it is, so what touches stays together. */
const CRUSH = /* glsl */ `
attribute vec3 aOn;
attribute vec4 iSides;
attribute vec4 iAlong;
attribute vec4 iRoof;
uniform vec3 uHalf;
varying vec3 vOn;
varying vec3 vHurt;
float bump(float x, float w) { return exp(-(x * x) / (w * w)); }
vec3 crush(vec3 p, out float much) {
  vec3 h = uHalf;
  const float ZONE = 1.3;
  float front = iSides.x * clamp((p.x - h.x) / ZONE + 1.0, 0.0, 1.0) * mix(0.45, 1.0, bump(p.z - iAlong.x * 2.0 * h.z, h.z));
  float rear = iSides.y * clamp((-p.x - h.x) / ZONE + 1.0, 0.0, 1.0) * mix(0.45, 1.0, bump(p.z - iAlong.y * 2.0 * h.z, h.z));
  float low = mix(1.0, 0.55, clamp(p.y / h.y, 0.0, 1.0));
  float left = iSides.z * clamp(-p.z / h.z, 0.0, 1.0) * low * bump(p.x - iAlong.z * 2.0 * h.x, 0.45 * h.x);
  float right = iSides.w * clamp(p.z / h.z, 0.0, 1.0) * low * bump(p.x - iAlong.w * 2.0 * h.x, 0.45 * h.x);
  float roof = iRoof.x * clamp(p.y / h.y, 0.0, 1.0) * mix(0.4, 1.0, bump(p.x - iRoof.y * 2.0 * h.x, 0.6 * h.x));
  much = front + rear + left + right + roof;
  vec3 d = vec3(rear - front, -roof, left - right);
  // The hood and the trunk lid fold up as the ends go in.
  if (p.y > 0.0) d.y += 0.9 * (front * (1.0 - front / max(iSides.x, 0.001)) + rear * (1.0 - rear / max(iSides.y, 0.001)));
  if (aOn.x > -0.5 || aOn.x < -1.5) {
    vec3 w = vec3(dot(p, vec3(5.1, 9.7, 7.3)), dot(p, vec3(8.9, 4.3, 6.1)), dot(p, vec3(6.7, 7.9, 4.7))) + iRoof.w * 6.28;
    d += 0.28 * min(much, 0.35) * (sin(w) * 0.6 + sin(w.yzx * 2.3 + 1.7) * 0.4);
  }
  return p + d;
}
`;
/** How far in all of a dented roof is (m): what the car lies lower by, upside down. (CRUSH's roof, at the end of it
 *  farther from the hit.) */
export function roofDown(kind: VehicleKind, dent: number, at: number): number {
  const [from, to] = CARS[kind] ? [CARS[kind]!.back, CARS[kind]!.front] : [-0.5, 0.5];
  const far = Math.max(Math.abs(from - at), Math.abs(to - at)) * 2;
  return dent * (0.4 + 0.6 * Math.exp(-((far / 0.6) ** 2)));
}

/** Broken glass: a windshield stays, white with cracks; the rest is gone but for shards at its rim, and the seats show. */
const GLASS_GONE = /* glsl */ `
if (vOn.x > 0.5 && vHurt.y > 0.5) {
  vec2 u = vOn.yz;
  if (vOn.x < 1.5) {
    // A web of cracks round where it took the hit: spokes, and rings between them.
    vec2 d = (u - vec2(0.25 + 0.5 * vHurt.z, 0.35 + 0.3 * fract(vHurt.z * 7.3))) * vec2(1.5, 0.9);
    float r = length(d);
    float a = (atan(d.y, d.x) / 6.2832 + 0.5) * 17.0 + 0.25 * sin(r * 14.0 + vHurt.z * 9.0);
    float n = fract(sin(floor(a) * 12.99 + vHurt.z * 78.2) * 43758.5);
    float spoke = (0.5 - abs(fract(a) - 0.5)) * r * 0.37;
    float ring = (0.5 - abs(fract(r * 9.0 + n) - 0.5)) / 9.0;
    float crack = smoothstep(0.012, 0.002, min(spoke, ring));
    float white = smoothstep(0.45, 0.0, r);
    diffuseColor.rgb = mix(mix(vec3(0.07, 0.085, 0.09), vec3(0.4, 0.44, 0.45), max(white, 0.5 * n)), vec3(0.7, 0.75, 0.76), crack);
  } else {
    // (A few uneven teeth, most of the rim clean.)
    vec2 off = min(u, 1.0 - u);
    float rim = min(off.x, off.y);
    float along = (off.x < off.y ? u.y * 4.0 + floor(u.x + 0.5) * 9.0 : u.x * 6.0 + floor(u.y + 0.5) * 17.0) + vOn.x * 1.7;
    float one = fract(sin(floor(along) * 91.7 + vOn.x) * 437.5);
    float jag = max(0.0, 1.0 - 2.0 * abs(fract(along) - 0.5) / (0.35 + 0.6 * one)) * step(0.4, one) * one;
    float seat = step(u.y, 0.52) * step(abs(u.x - 0.45), 0.24);
    diffuseColor.rgb = rim < 0.24 * jag ? vec3(0.45, 0.54, 0.53) : mix(vec3(0.006), vec3(0.09, 0.085, 0.08), seat);
  }
}
`;

/** Drawn in full within this of the camera (m), by the tier's shape level; looked at again once the camera
 *  has moved this far (m). */
const NEAR = [90, 160, 240] as const;
const AGAIN = 20;

const MESHES = ["full", "far", "hurt"] as const;
const [WHOLE, FAR, BENT] = [0, 1, 2] as const;
/** The damaged ones' own numbers. */
const DENTS = ["iSides", "iAlong", "iRoof"] as const;

export interface VehicleLayer {
  readonly group: THREE.Group;
  setDetail(level: number): void;
  sync(yard: VehicleYard | null, camera: { x: number; y: number; z: number }, damageColors: boolean, bodies?: BodyView<VehicleYard> | null): void;
  /** Triangles drawn now. */
  triangles(): number;
  /** Draw those in view only (REND-51); until then all are drawn. */
  show(frustum: THREE.Frustum): void;
}

export function createVehicleLayer(): VehicleLayer {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  // The instance's color is its paint's only.
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aPaint;").replace("#include <color_vertex>", "vColor = color;\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aPaint);\n#endif");
  };
  mat.customProgramCacheKey = () => "vehicle";
  /** The damaged ones' (one a kind: they differ in size). */
  const bent = (kind: VehicleKind): THREE.MeshLambertMaterial => {
    const o = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const { length, height, width } = VEHICLES[kind];
    const half = { value: new THREE.Vector3(length / 2, height / 2, width / 2) };
    o.onBeforeCompile = (sh) => {
      mat.onBeforeCompile(sh, null as unknown as THREE.WebGLRenderer);
      sh.uniforms.uHalf = half;
      sh.vertexShader = sh.vertexShader.replace("attribute float aPaint;", `attribute float aPaint;${CRUSH}`).replace(
        "#include <begin_vertex>",
        `float much;
vec3 transformed = crush(position, much);
vOn = aOn;
vHurt = vec3(much, aOn.x > 0.5 ? float((uint(iRoof.z + 0.5) >> uint(aOn.x - 0.5)) & 1u) : 0.0, iRoof.w);
if (aOn.x < -1.5 && much > 0.08) vColor.rgb = vec3(0.02);
vColor.rgb = mix(vColor.rgb, vec3(0.16), 0.45 * aPaint * smoothstep(0.05, 0.4, much));`,
      );
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vOn;\nvarying vec3 vHurt;").replace("#include <color_fragment>", `#include <color_fragment>${GLASS_GONE}`);
    };
    o.customProgramCacheKey = () => "vehicle-hurt";
    return o;
  };
  interface Pair {
    ids: number[];
    full: THREE.InstancedMesh;
    far: THREE.InstancedMesh;
    /** Those with dents near the camera (made when the first is). */
    hurt: THREE.InstancedMesh | null;
    kind: VehicleKind;
    /** Those far away are drawn by the cells in view (REND-51): each has its slot there for good, of no size while it is near. The few near
     *  ones have theirs as they come (`near`: which vehicle each slot draws), and are drawn in view or not. */
    cells: CellDraws;
    near: Record<"full" | "hurt", number[]>;
    /** The slots written since the last upload (REND-38). */
    changed: Record<"full" | "far" | "hurt", ChangedSlots>;
  }
  let pairs: Pair[] = [];
  let last: VehicleYard | null = null;
  let lastVersion = -1;
  let lastColors: boolean | null = null;
  let level = NEAR.length - 1;
  let from: { x: number; y: number; z: number } | null = null;
  /** Vehicles that have their slots. */
  let known = 0;
  let mats = new Float32Array(0);
  let cols = new Float32Array(0);
  let hurts = new Float32Array(0);
  /** Where each is drawn: its kind's pair, which of its meshes, the slot there, and its slot among the far ones. */
  let pairOf = new Uint8Array(0);
  let meshOf = new Uint8Array(0);
  let slotOf = new Int32Array(0);
  let farSlot = new Int32Array(0);
  let bodies: BodyView<VehicleYard> | null = null;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const c = new THREE.Color();

  function clear(): void {
    for (const k of pairs) {
      k.cells.dispose(true);
      for (const o of [k.full, k.hurt]) {
        if (!o) continue;
        group.remove(o);
        if (o === k.hurt) (o.material as THREE.Material).dispose();
        o.geometry.dispose();
        o.dispose();
      }
    }
    pairs = [];
  }

  function mesh(g: THREE.BufferGeometry, material: THREE.Material, most: number): THREE.InstancedMesh {
    const o = new THREE.InstancedMesh(g, material, most);
    o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    o.setColorAt(0, c.setHex(0xffffff));
    o.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    o.frustumCulled = false;
    o.count = 0;
    group.add(o);
    return o;
  }

  /** The mesh for a kind's damaged ones. */
  function hurtMesh(k: Pair): THREE.InstancedMesh {
    if (k.hurt) return k.hurt;
    const g = vehicleShape(k.kind, true, HURT_EDGE[k.kind]).geometry(VEHICLES[k.kind].height);
    for (const name of DENTS) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(k.ids.length * 4), 4).setUsage(THREE.DynamicDrawUsage));
    k.hurt = mesh(g, bent(k.kind), k.ids.length);
    k.hurt.name = `${k.kind}-hurt`;
    return k.hurt;
  }

  function build(yard: VehicleYard): void {
    clear();
    known = 0;
    [mats, cols, hurts] = [new Float32Array(0), new Float32Array(0), new Float32Array(0)];
    [slotOf, farSlot, meshOf, pairOf] = [new Int32Array(0), new Int32Array(0), new Uint8Array(0), new Uint8Array(0)];
    extend(yard);
  }

  /** The vehicles from number `known` on get their slots: all at first, later those of a generated town's tiles that joined. */
  function extend(yard: VehicleYard): void {
    const n = yard.specs.length;
    mats = grown(mats, n * 16);
    cols = grown(cols, n * 3);
    hurts = grown(hurts, n * HURT);
    slotOf = grown(slotOf, n);
    farSlot = grown(farSlot, n);
    meshOf = grown(meshOf, n);
    meshOf.fill(FAR, known, n);
    pairOf = grown(pairOf, n);
    const { order, from } = inCells(n - known, (i) => yard.specs[known + i]!);
    const cellOf = new Int32Array(n - known);
    from.slice(0, -1).forEach((r, k) => {
      for (let s = r; s < from[k + 1]!; s++) cellOf[order[s]!] = k;
    });
    const kinds = new Map<VehicleKind, number[]>();
    for (const o of order) {
      const { kind } = yard.specs[known + o]!;
      (kinds.get(kind) ?? kinds.set(kind, []).get(kind)!).push(known + o);
    }
    for (const [kind, more] of kinds) {
      let p = pairs.findIndex((k) => k.kind === kind);
      if (p < 0) {
        const mk = (full: boolean) => {
          const o = mesh(vehicleShape(kind, full).geometry(VEHICLES[kind].height), mat, more.length);
          o.name = `${kind}-${full ? "near" : "far"}`;
          return o;
        };
        const [full, far] = [mk(true), mk(false)];
        p = pairs.push({ ids: [], kind, full, far, hurt: null, cells: new CellDraws(far, [0]), near: { full: [], hurt: [] }, changed: { full: new ChangedSlots(), far: new ChangedSlots(), hurt: new ChangedSlots() } }) - 1;
      }
      const k = pairs[p]!;
      const had = k.ids.length;
      const starts: number[] = [];
      more.forEach((i, s) => {
        pairOf[i] = p;
        slotOf[i] = farSlot[i] = had + s;
        if (!s || cellOf[i - known] !== cellOf[more[s - 1]! - known]) starts.push(had + s);
        k.ids.push(i);
      });
      const all = k.ids.length;
      makeRoom(k.far, all, k.cells);
      makeRoom(k.full, all);
      if (k.hurt && makeRoom(k.hurt, all)) for (const name of DENTS) k.hurt.geometry.setAttribute(name, roomier(k.hurt.geometry.attributes[name] as THREE.InstancedBufferAttribute, all));
      k.far.count = all;
      k.cells.add([...starts, all]);
    }
    known = n;
  }

  /** Where it is drawn (`p`, `q`): on its way, or as the sim has it. */
  function place(yard: VehicleYard, i: number): void {
    const s = yard.states[i]!;
    const at = bodies?.at(i);
    if (at) {
      p.set(at[0], at[1], at[2]);
      q.set(at[3], at[4], at[5], at[6]);
      return;
    }
    p.set(...s.pos);
    q.set(...s.q);
  }

  function pose(yard: VehicleYard, i: number, damageColors: boolean): void {
    const s = yard.states[i]!;
    place(yard, i);
    // (Over on a crushed roof it lies that much lower: the sim's box keeps its height.)
    if (s.dents[4]! > 0) p.y -= Math.max(0, 2 * (q.x * q.x + q.z * q.z) - 1) * roofDown(yard.specs[i]!.kind, s.dents[4]!, s.dentAt[4]!);
    m.compose(p, q, one).toArray(mats, i * 16);
    const fate = damageColors ? vehicleFate(s) : "parked";
    c.setHex(fate === "parked" ? yard.specs[i]!.color : FATE_COLORS[fate]).toArray(cols, i * 3);
    if (!s.dents.some((d) => d > 0)) return;
    const v = yard.specs[i]!;
    hurts.set([...s.dents.slice(0, 4), ...s.dentAt.slice(0, 4), s.dents[4], s.dentAt[4], brokenWindows(v.kind, v.id, s.dents, s.dentAt), (v.id * 0.618034) % 1], i * HURT);
  }

  /** Vehicle i as it is now into slot n of the mesh `which` of its kind. */
  function write(k: Pair, which: number, n: number, i: number): void {
    const name = MESHES[which]!;
    const to = k[name]!;
    (to.instanceMatrix.array as Float32Array).set(mats.subarray(i * 16, i * 16 + 16), n * 16);
    (to.instanceColor!.array as Float32Array).set(cols.subarray(i * 3, i * 3 + 3), n * 3);
    if (which === BENT) for (const [j, name] of DENTS.entries()) (to.geometry.attributes[name]!.array as Float32Array).set(hurts.subarray(i * HURT + j * 4, i * HURT + j * 4 + 4), n * 4);
    k.changed[name].add(n);
  }

  /** Take vehicle i out of the mesh it is drawn in: among the near ones the last one takes its slot. */
  function leave(k: Pair, i: number): void {
    const name = MESHES[meshOf[i]!]!;
    const n = slotOf[i]!;
    if (name === "far") {
      (k.far.instanceMatrix.array as Float32Array).fill(0, n * 16, n * 16 + 16);
      k.changed.far.add(n);
      return;
    }
    const last = k.near[name].pop()!;
    k[name]!.count = k.near[name].length;
    if (last === i) return;
    k.near[name][n] = last;
    slotOf[last] = n;
    write(k, meshOf[i]!, n, last);
  }

  /** Vehicle i into the mesh that draws it as near and as damaged as it is, if it isn't there; `again`: it has changed. */
  function settle(yard: VehicleYard, i: number, again: boolean): void {
    const o = i * 16;
    const at = from!;
    const close = (mats[o + 12]! - at.x) ** 2 + (mats[o + 13]! - at.y) ** 2 + (mats[o + 14]! - at.z) ** 2 < NEAR[level]! ** 2;
    const which = !close ? FAR : yard.states[i]!.dents.some((d) => d > 0) ? BENT : WHOLE;
    const k = pairs[pairOf[i]!]!;
    if (which !== meshOf[i]) {
      leave(k, i);
      meshOf[i] = which;
      if (which === FAR) slotOf[i] = farSlot[i]!;
      else {
        const mesh = which === BENT ? hurtMesh(k) : k.full;
        const list = k.near[which === BENT ? "hurt" : "full"];
        slotOf[i] = list.push(i) - 1;
        mesh.count = list.length;
      }
    } else if (!again) return;
    write(k, which, slotOf[i]!, i);
  }

  return {
    group,
    setDetail(l) {
      level = Math.max(0, Math.min(NEAR.length - 1, l));
      from = null;
    },
    triangles: () => pairs.reduce((n, k) => [[k.full, k.near.full.length], [k.far, k.ids.length - k.near.full.length - k.near.hurt.length], [k.hurt, k.near.hurt.length]].reduce((m, [o, count]) => m + (o ? ((count as number) * (o as THREE.Mesh).geometry.attributes.position!.count) / 3 : 0), n), 0),
    show(frustum) {
      for (const k of pairs) k.cells.show(frustum);
    },
    sync(yard, camera, damageColors, view = null) {
      bodies = view;
      if (!yard) {
        if (last) clear();
        last = null;
        return;
      }
      const fresh = yard !== last;
      if (fresh) build(yard);
      const had = known;
      if (yard.specs.length > had) extend(yard);
      const all = fresh || damageColors !== lastColors;
      const moved = !from || Math.hypot(camera.x - from.x, camera.y - from.y, camera.z - from.z) > AGAIN;
      const changed = yard.version !== lastVersion || all ? new Set(yard.takeViewChanges()) : new Set<number>();
      // (Those on their way, REND-40.)
      if (bodies) for (const i of bodies.moving) changed.add(i);
      for (let i = had; i < known; i++) changed.add(i);
      if (!all && !moved && !changed.size) return;
      last = yard;
      lastVersion = yard.version;
      lastColors = damageColors;
      if (moved) from = { ...camera };
      if (all) for (let i = 0; i < yard.specs.length; i++) pose(yard, i, damageColors);
      else for (const i of changed) pose(yard, i, damageColors);
      if (all || moved) for (let i = 0; i < yard.specs.length; i++) settle(yard, i, all || changed.has(i));
      else for (const i of changed) settle(yard, i, true);
      for (const k of pairs) {
        k.changed.full.mark(k.full.instanceMatrix, k.full.instanceColor);
        k.cells.wrote(k.changed.far.mark(k.far.instanceMatrix, k.far.instanceColor));
        if (k.hurt) k.changed.hurt.mark(k.hurt.instanceMatrix, k.hurt.instanceColor, ...DENTS.map((name) => k.hurt!.geometry.attributes[name] as THREE.InstancedBufferAttribute));
      }
    },
  };
}
