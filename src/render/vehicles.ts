/**
 * Parked and thrown vehicles (Spec 23, REND-36): one shape per kind, instanced, painted per vehicle. Those
 * near the camera are drawn in full (wheels, windows, lights), the rest as a body and a cabin. Each is drawn
 * at its own pose, so a car in a garage shows once the garage is open. Reads the sim's state only.
 */
import * as THREE from "three";
import { VEHICLES } from "../config/vehicles";
import type { VehicleKind } from "../config/vehicles";
import { vehicleFate } from "../sim/vehicles";
import type { VehicleFate, VehicleYard } from "../sim/vehicles";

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

/** Triangles in the vehicle's frame (x to the nose, y up from the ground, z to its right). */
class Shape {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly paint: number[] = [];
  private readonly c = new THREE.Color();

  tri(a: P3, b: P3, c: P3, color: number): void {
    this.c.setHex(color === PAINT ? 0xffffff : color);
    for (const p of [a, b, c]) {
      this.pos.push(...p);
      this.col.push(this.c.r, this.c.g, this.c.b);
      this.paint.push(color === PAINT ? 1 : 0);
    }
  }
  quad(a: P3, b: P3, c: P3, d: P3, color: number): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }
  /** A side view (x, y, half-width there; counterclockwise from +z) from side to side. `edges`: each edge's
   *  color, from its first point; null: open. */
  hull(outline: readonly (readonly [number, number, number])[], side: number, edges: number | readonly (number | null)[]): void {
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
      this.quad([x0, y0, w0], [x0, y0, -w0], [x1, y1, -w1], [x1, y1, w1], e);
    }
  }
  /** Both sides' pane: corners (x, y, half-width) counterclockwise from +z, just off the body. */
  panes(corners: readonly (readonly [number, number, number])[], color: number): void {
    const [a, b, c, d] = corners.map(([x, y, w]) => [x, y, w + 0.012] as const) as [P3, P3, P3, P3];
    const m = ([x, y, z]: P3): P3 => [x, y, -z];
    this.quad(a, b, c, d, color);
    this.quad(m(d), m(c), m(b), m(a), color);
  }
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number): void {
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color);
  }
  /** A wheel at x, its outer face at ±z. */
  wheels(x: number, r: number, z: number, width: number, sides = 10): void {
    for (const s of [1, -1]) {
      const at = (k: number, zz: number, rr = r): P3 => [x + rr * Math.cos((2 * Math.PI * k) / sides), r + rr * Math.sin((2 * Math.PI * k) / sides), s * zz];
      for (let k = 0; k < sides; k++) {
        const out: [P3, P3, P3] = [at(0, z, 0), at(k, z), at(k + 1, z)];
        const hub: [P3, P3, P3] = [at(0, z + 0.01, 0), at(k, z + 0.01, 0.58 * r), at(k + 1, z + 0.01, 0.58 * r)];
        const back: [P3, P3, P3] = [at(0, z - width, 0), at(k + 1, z - width), at(k, z - width)];
        for (const [t, c] of [[out, TIRE], [hub, HUB], [back, TIRE]] as const) s > 0 ? this.tri(t[0], t[1], t[2], c) : this.tri(t[0], t[2], t[1], c);
        const [a, b, c, d] = [at(k, z), at(k, z - width), at(k + 1, z - width), at(k + 1, z)];
        s > 0 ? this.quad(a, b, c, d, TIRE) : this.quad(d, c, b, a, TIRE);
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

function car(kind: VehicleKind, k: CarLook, full: boolean): Shape {
  const { length: L, width: W, height: H, wheelbase, track } = VEHICLES[kind];
  const s = new Shape();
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
  s.hull(cabin, full ? PAINT : GLASS, [null, GLASS, PAINT, GLASS]);
  if (!full) return s;
  const top = 0.9;
  const side = (y: number) => w * 0.97 + (r - w * 0.97) * ((y - k.belt) / (1 - k.belt));
  // How far the windshield and the rear window lean in at height y (shares).
  const lean = (y: number) => (y - k.belt) / (1 - k.belt);
  for (const [a, b] of k.panes) {
    const y0 = k.belt + 0.03;
    const y1 = k.belt + (1 - k.belt) * top - 0.02;
    const clampX = (x: number, y: number) => Math.min(Math.max(x, k.foot + (k.back - k.foot) * lean(y) + 0.015), k.cowl + (k.front - k.cowl) * lean(y) - 0.015);
    s.panes([[X(clampX(a, y0)), Y(y0), side(y0)], [X(clampX(b, y0)), Y(y0), side(y0)], [X(clampX(b, y1)), Y(y1), side(y1)], [X(clampX(a, y1)), Y(y1), side(y1)]], GLASS);
  }
  if (pickup) {
    // The bed: walls over its dark floor, and the tailgate.
    for (const z of [w - 0.05, -w + 0.05]) s.box(X(-0.5), X(k.foot), Y(k.deck), Y(k.deck + 0.09), z - 0.05, z + 0.05, PAINT);
    s.box(X(-0.5), X(-0.488), Y(k.deck), Y(k.deck + 0.09), -w + 0.1, w - 0.1, PAINT);
  }
  // Lamps, the grille and bumpers.
  for (const z of [1, -1]) {
    s.box(X(0.47), X(0.497), Y(k.nose - 0.12), Y(k.nose - 0.03), z * w * 0.72 - 0.16, z * w * 0.72 + 0.16, LAMP);
    s.box(X(-0.502), X(-0.48), Y(k.deck - 0.17), Y(k.deck - 0.05), z * w * 0.76 - 0.13, z * w * 0.76 + 0.13, TAIL);
  }
  s.box(X(0.47), X(0.499), Y(k.sill + 0.06), Y(k.nose - 0.13), -w * 0.5, w * 0.5, BLACK);
  const rr = k.wheel;
  for (const x of [wheelbase / 2, -wheelbase / 2]) s.wheels(x, rr, track / 2 + 0.125, 0.22);
  return s;
}

function bus(full: boolean): Shape {
  const { length: L, width: W, height: H, wheelbase, track } = VEHICLES.bus;
  const s = new Shape();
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
    s.panes([[x + 0.05, y0, w], [x + pitch - 0.05, y0, w], [x + pitch - 0.05, y1, w], [x + 0.05, y1, w]], GLASS);
  }
  for (const y of [0.95, 1.3, 1.62]) s.panes([[-L / 2, y, w], [cab, y, w], [cab, y + 0.06, w], [-L / 2, y + 0.06, w]], BLACK);
  s.box(cab, cab + 0.02, 1.75, 2.75, -w * 0.85, w * 0.85, GLASS);
  s.box(-L / 2 - 0.02, -L / 2, 1.75, 2.5, -w * 0.7, w * 0.7, GLASS);
  s.box(nose, nose + 0.1, 0.45, 0.7, -w * 0.85, w * 0.85, BLACK);
  s.box(nose, nose + 0.02, 0.8, 1.35, -w * 0.4, w * 0.4, BLACK);
  s.box(-L / 2 - 0.1, -L / 2, 0.45, 0.7, -w, w, BLACK);
  for (const z of [1, -1]) {
    s.box(nose, nose + 0.03, 0.95, 1.2, z * w * 0.6 - 0.12, z * w * 0.6 + 0.12, LAMP);
    s.box(-L / 2 - 0.03, -L / 2, 1.2, 1.4, z * w * 0.8 - 0.1, z * w * 0.8 + 0.1, TAIL);
  }
  for (const x of [cab + 0.35, cab + 0.35 - wheelbase]) s.wheels(x, 0.5, track / 2 + 0.17, 0.3);
  return s;
}

function trailer(full: boolean): Shape {
  const { length: L, width: W, height: H, track } = VEHICLES.trailer;
  const s = new Shape();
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
  for (const z of [1, -1]) s.box(-L / 2 - 0.03, -L / 2, 1.22, 1.32, z * w * 0.85 - 0.1, z * w * 0.85 + 0.1, TAIL);
  s.box(-L / 2 + 0.9, -L / 2 + 3.3, 0.85, 1.2, -0.5, 0.5, UNDER);
  for (const x of [-L / 2 + 1.35, -L / 2 + 2.6]) s.wheels(x, 0.5, track / 2 + 0.2, 0.5);
  return s;
}

/** A kind's shape, in full or as seen from afar. */
export function vehicleShape(kind: VehicleKind, full: boolean): Shape {
  return kind === "bus" ? bus(full) : kind === "trailer" ? trailer(full) : car(kind, CARS[kind]!, full);
}

/** Drawn in full within this of the camera (m), by the tier's shape level; looked at again once the camera
 *  has moved this far (m). */
const NEAR = [90, 160, 240] as const;
const AGAIN = 20;

export interface VehicleLayer {
  readonly group: THREE.Group;
  setDetail(level: number): void;
  sync(yard: VehicleYard | null, camera: { x: number; y: number; z: number }, damageColors: boolean): void;
  /** Triangles drawn now. */
  triangles(): number;
}

export function createVehicleLayer(): VehicleLayer {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  // The instance's color is its paint's only.
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aPaint;").replace("#include <color_vertex>", "vColor = color;\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aPaint);\n#endif");
  };
  mat.customProgramCacheKey = () => "vehicle";
  interface Pair {
    ids: number[];
    full: THREE.InstancedMesh;
    far: THREE.InstancedMesh;
  }
  let pairs: Pair[] = [];
  let last: VehicleYard | null = null;
  let lastVersion = -1;
  let lastColors: boolean | null = null;
  let level = NEAR.length - 1;
  let from: { x: number; y: number; z: number } | null = null;
  let mats = new Float32Array(0);
  let cols = new Float32Array(0);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const c = new THREE.Color();

  function clear(): void {
    for (const k of pairs) for (const o of [k.full, k.far]) {
      group.remove(o);
      o.geometry.dispose();
      o.dispose();
    }
    pairs = [];
  }

  function build(yard: VehicleYard): void {
    clear();
    const kinds = new Map<VehicleKind, number[]>();
    yard.specs.forEach((s, i) => (kinds.get(s.kind) ?? kinds.set(s.kind, []).get(s.kind)!).push(i));
    for (const [kind, ids] of kinds) {
      const mk = (full: boolean) => {
        const o = new THREE.InstancedMesh(vehicleShape(kind, full).geometry(VEHICLES[kind].height), mat, ids.length);
        o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        o.setColorAt(0, c.setHex(0xffffff));
        o.instanceColor!.setUsage(THREE.DynamicDrawUsage);
        o.frustumCulled = false;
        o.count = 0;
        group.add(o);
        return o;
      };
      pairs.push({ ids, full: mk(true), far: mk(false) });
    }
    mats = new Float32Array(yard.specs.length * 16);
    cols = new Float32Array(yard.specs.length * 3);
  }

  function pose(yard: VehicleYard, i: number, damageColors: boolean): void {
    const s = yard.states[i]!;
    m.compose(p.set(...s.pos), q.set(...s.q), one).toArray(mats, i * 16);
    const fate = damageColors ? vehicleFate(s) : "parked";
    c.setHex(fate === "parked" ? yard.specs[i]!.color : FATE_COLORS[fate]).toArray(cols, i * 3);
  }

  return {
    group,
    setDetail(l) {
      level = Math.max(0, Math.min(NEAR.length - 1, l));
      from = null;
    },
    triangles: () => pairs.reduce((n, k) => n + (k.full.count * k.full.geometry.attributes.position!.count + k.far.count * k.far.geometry.attributes.position!.count) / 3, 0),
    sync(yard, camera, damageColors) {
      if (!yard) {
        if (last) clear();
        last = null;
        return;
      }
      const fresh = yard !== last;
      if (fresh) build(yard);
      const all = fresh || damageColors !== lastColors;
      const moved = !from || Math.hypot(camera.x - from.x, camera.y - from.y, camera.z - from.z) > AGAIN;
      if (!all && !moved && yard.version === lastVersion) return;
      const changed = yard.takeViewChanges();
      if (all) for (let i = 0; i < yard.specs.length; i++) pose(yard, i, damageColors);
      else for (const i of changed) pose(yard, i, damageColors);
      last = yard;
      lastVersion = yard.version;
      lastColors = damageColors;
      if (moved) from = { ...camera };
      const near = NEAR[level]! ** 2;
      const at = from!;
      for (const k of pairs) {
        let a = 0;
        let b = 0;
        const [A, B] = [k.full.instanceMatrix.array as Float32Array, k.far.instanceMatrix.array as Float32Array];
        const [Ac, Bc] = [k.full.instanceColor!.array as Float32Array, k.far.instanceColor!.array as Float32Array];
        for (const i of k.ids) {
          const o = i * 16;
          const close = (mats[o + 12]! - at.x) ** 2 + (mats[o + 13]! - at.y) ** 2 + (mats[o + 14]! - at.z) ** 2 < near;
          const [M, C, n] = close ? [A, Ac, a++] : [B, Bc, b++];
          for (let j = 0; j < 16; j++) M[n * 16 + j] = mats[o + j]!;
          for (let j = 0; j < 3; j++) C[n * 3 + j] = cols[i * 3 + j]!;
        }
        for (const [mesh, n] of [[k.full, a], [k.far, b]] as const) {
          mesh.count = n;
          for (const [attr, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
            attr.clearUpdateRanges();
            attr.addUpdateRange(0, n * size);
            attr.needsUpdate = n > 0;
          }
        }
      }
    },
  };
}
