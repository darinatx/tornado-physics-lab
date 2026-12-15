/**
 * Trees (Spec 15 §Rendering, Spec 06): low-poly trunks and crowns, instanced. Standing trees lean
 * by their computed deflection; failed ones topple as a rigid body under gravity (an uprooted tree
 * about its root plate's lee edge, a snapped top about the break) and lie where they fell. Reads
 * the sim's tree state only.
 */
import * as THREE from "three";
import { crownBase, crownLength, rootPlate } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";
import { pressureZ } from "../core/trees/load";
import { upright } from "../core/trees/debris";
import type { TreeStand } from "../sim/trees";
import { TREE_SHAPES } from "../config/render";

/** DI 27/28 DOD colors (Spec 06 damage colors, the houses' palette by severity). */
const TREE_DOD_COLORS = [0, 0xe9cf5b, 0xf08c3a, 0xe05a2e, 0xc42b3a, 0x7d2a8c] as const;
const BARK = 0x5b4636;
const LEAF = { hardwood: 0x4d6a30, pine: 0x2f4a2c } as const;
const G = 9.81;

/**
 * A rigid rod toppling about its foot from near upright: θ'' = (3g / 2L) sin θ. Tabulated in the
 * dimensionless time τ = t·√(3g/2L) from θ₀ = 0.05 rad (the lean at failure, about), to π/2.
 */
const TOPPLE: number[] = (() => {
  const out: number[] = [];
  let th = 0.05;
  let w = 0;
  const dtau = 0.01;
  while (th < Math.PI / 2) {
    out.push(th);
    // Semi-implicit Euler, fine at this step for the view.
    w += Math.sin(th) * dtau;
    th += w * dtau;
  }
  out.push(Math.PI / 2);
  return out;
})();

/** Angle from vertical (rad) of a rod of length L toppled for t seconds, capped at `rest`. */
export function toppleAngle(t: number, L: number, rest: number): number {
  if (t <= 0) return 0.05;
  const tau = t * Math.sqrt((3 * G) / (2 * Math.max(L, 0.5)));
  const k = tau / 0.01;
  const th = k >= TOPPLE.length - 1 ? Math.PI / 2 : TOPPLE[Math.floor(k)]! + (TOPPLE[Math.floor(k) + 1]! - TOPPLE[Math.floor(k)]!) * (k - Math.floor(k));
  return Math.min(th, rest);
}

export interface TreeLayer {
  readonly group: THREE.Group;
  /** Shapes for a quality tier (Spec 15 v1.6): an index into TREE_SHAPES. Poses and colors stay. */
  setDetail(level: number): void;
  /** Vertices drawn per frame (TREE-14). */
  vertices(): number;
  /** The part meshes (tests). */
  readonly meshes: Readonly<Record<MeshKey, THREE.InstancedMesh>> | null;
  /** Redraw the trees whose state changed (all after a new stand or a color change); `time` is
   *  the sim time, for the ones still falling. */
  sync(stand: TreeStand | null, time: number, damageColors: boolean): void;
}

export type MeshKey = "trunk" | "top" | "hardwood" | "pine" | "plate";
const KEYS: readonly MeshKey[] = ["trunk", "top", "hardwood", "pine", "plate"];

/** Unit shapes at a detail level: the trunk tapers from DBH at the ground toward the top (drawn
 *  to 0.8 H, inside the crown); crowns are a diamond (hardwood) and a cone (pine) one unit tall,
 *  centred. */
function shapes(level: number): Record<MeshKey, THREE.BufferGeometry> {
  const d = TREE_SHAPES[Math.max(0, Math.min(TREE_SHAPES.length - 1, level))]!;
  const trunk = new THREE.CylinderGeometry(0.1, 0.5, 1, d.trunkSides, 1).translate(0, 0.5, 0);
  return {
    trunk,
    top: trunk,
    hardwood: new THREE.OctahedronGeometry(0.5, d.crownDetail),
    pine: new THREE.ConeGeometry(0.5, 1, d.pineSides),
    plate: new THREE.CylinderGeometry(0.5, 0.42, 1, d.plateSides),
  };
}

export function createTreeLayer(): TreeLayer {
  const group = new THREE.Group();
  const byLevel = new Map<number, Record<MeshKey, THREE.BufferGeometry>>();
  const shapesAt = (level: number) => byLevel.get(level) ?? byLevel.set(level, shapes(level)).get(level)!;
  let level = TREE_SHAPES.length - 1;
  let geoms = shapesAt(level);
  let meshes: Record<MeshKey, THREE.InstancedMesh> | null = null;
  // Each mesh draws only the trees with that part (v1.6): a tree's slot in each mesh (−1: none).
  // Crowns by kind, fixed; a broken top and a root plate on demand, once a tree fails that way.
  const slot: Record<MeshKey, Int32Array> = { trunk: new Int32Array(0), top: new Int32Array(0), hardwood: new Int32Array(0), pine: new Int32Array(0), plate: new Int32Array(0) };
  const used: Record<MeshKey, number> = { trunk: 0, top: 0, hardwood: 0, pine: 0, plate: 0 };
  // The slots changed since the last upload, per mesh.
  const dirty: Record<MeshKey, { lo: number; hi: number }> = { trunk: { lo: Infinity, hi: -1 }, top: { lo: Infinity, hi: -1 }, hardwood: { lo: Infinity, hi: -1 }, pine: { lo: Infinity, hi: -1 }, plate: { lo: Infinity, hi: -1 } };
  let last: TreeStand | null = null;
  let lastVersion = -1;
  let lastColors: boolean | null = null;
  /** Trees still toppling (their pose follows the sim time). */
  const falling = new Set<number>();
  const m = new THREE.Matrix4();
  const m2 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const color = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);

  function build(stand: TreeStand): void {
    if (meshes) for (const k of KEYS) group.remove(meshes[k]);
    const n = stand.specs.length;
    for (const k of KEYS) {
      slot[k] = new Int32Array(n).fill(-1);
      used[k] = 0;
    }
    for (let i = 0; i < n; i++) {
      slot.trunk[i] = used.trunk++;
      const kind = stand.specs[i]!.kind === "pine" ? "pine" : "hardwood";
      slot[kind][i] = used[kind]++;
    }
    const mk = (k: MeshKey, c: number, cap: number) => {
      const mesh = new THREE.InstancedMesh(geoms[k], new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), Math.max(cap, 1));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (let i = 0; i < cap; i++) {
        mesh.setMatrixAt(i, zero);
        mesh.setColorAt(i, color.setHex(c));
      }
      mesh.count = used[k];
      mesh.castShadow = true;
      group.add(mesh);
      return mesh;
    };
    meshes = { trunk: mk("trunk", BARK, n), top: mk("top", BARK, n), hardwood: mk("hardwood", LEAF.hardwood, used.hardwood), pine: mk("pine", LEAF.pine, used.pine), plate: mk("plate", 0x6b5640, n) };
    falling.clear();
  }

  /** Tree i's slot in mesh k, made on demand for a top or a root plate. */
  function slotOf(k: MeshKey, i: number): number {
    let s = slot[k][i]!;
    if (s < 0) {
      s = slot[k][i] = used[k]++;
      meshes![k].count = used[k];
    }
    const d = dirty[k];
    if (s < d.lo) d.lo = s;
    if (s > d.hi) d.hi = s;
    return s;
  }

  /** Rotation that tips +Y by `angle` toward direction `dir` (rad, from +X toward +Z). */
  function tip(out: THREE.Quaternion, angle: number, dir: number): THREE.Quaternion {
    // Y × (cos d, 0, sin d) = (sin d, 0, −cos d)
    axis.set(Math.sin(dir), 0, -Math.cos(dir));
    return out.setFromAxisAngle(axis, angle);
  }

  /** The view's rotation for a body pose: the body's rotation less its upright one at failure
   *  (body x up, y along the fall), so the upright tree's +Y follows the stem. */
  function bodyRot(out: THREE.Quaternion, b: readonly number[], fallDir: number): THREE.Quaternion {
    const u = upright(fallDir);
    q2.set(u[0], u[1], u[2], u[3]).invert();
    return out.set(b[3]!, b[4]!, b[5]!, b[6]!).multiply(q2);
  }

  /** Place a unit part: local transform (scale, then offset from the pivot), then the tree's
   *  rotation about the pivot. */
  function place(k: MeshKey, i: number, pivot: THREE.Vector3, rot: THREE.Quaternion, off: THREE.Vector3, size: THREE.Vector3): void {
    m.compose(off, q2.identity(), size);
    m2.compose(pivot, rot, scl.set(1, 1, 1));
    meshes![k].setMatrixAt(slotOf(k, i), m2.multiply(m));
  }

  /** Hide tree i's part k, if it has a slot there. */
  function hide(k: MeshKey, i: number): void {
    if (slot[k][i]! >= 0) meshes![k].setMatrixAt(slotOf(k, i), zero);
  }

  function paint(k: MeshKey, i: number, c: number): void {
    if (slot[k][i]! >= 0) meshes![k].setColorAt(slotOf(k, i), color.setHex(c));
  }

  function pose(stand: TreeStand, i: number, time: number, damageColors: boolean): void {
    const t = stand.specs[i]!;
    const s = stand.states[i]!;
    const crown: MeshKey = t.kind === "pine" ? "pine" : "hardwood";
    const H = t.height;
    const cl = crownLength(t);
    const cb = crownBase(t);
    // Crown thins as limbs and branches go: its width with the area left.
    const cw = t.crownWidth * Math.sqrt(s.crownLeft);
    const off = new THREE.Vector3();
    const size = new THREE.Vector3();
    const pivot = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    hide("top", i);
    hide("plate", i);
    if (s.mode === "standing") {
      pivot.set(t.x, 0, t.z);
      tip(rot, Math.atan2(s.lean, pressureZ(t)), s.leanDir);
      place("trunk", i, pivot, rot, off.set(0, 0, 0), size.set(t.dbh, 0.8 * H, t.dbh));
      place(crown, i, pivot, rot, off.set(0, cb + cl / 2, 0), size.set(cw, cl, cw));
    } else if (s.mode === "uprooted" && s.body) {
      // A rigid body in the heavy-debris world (Spec 15 v1.2): drawn at its pose.
      bodyRot(rot, s.body, s.fallDir);
      pivot.set(s.body[0], s.body[1], s.body[2]);
      const rp = rootPlate(t);
      place("trunk", i, pivot, rot, off.set(0, 0, 0), size.set(t.dbh, 0.8 * H, t.dbh));
      place(crown, i, pivot, rot, off.set(0, cb + cl / 2, 0), size.set(cw, cl, cw));
      place("plate", i, pivot, rot, off.set(0, -0.3, 0), size.set(2 * rp, 0.6, 2 * rp));
      falling.delete(i);
    } else if (s.mode === "uprooted") {
      // About the root plate's lee edge, until the crown props it (about 82°).
      const rp = rootPlate(t);
      pivot.set(t.x + Math.cos(s.fallDir) * rp, 0, t.z + Math.sin(s.fallDir) * rp);
      const th = toppleAngle(time - s.failTime, H, (82 * Math.PI) / 180);
      tip(rot, th, s.fallDir);
      // The trunk's foot relative to the pivot, in the upright tree's frame.
      const base = new THREE.Vector3(-Math.cos(s.fallDir) * rp, 0, -Math.sin(s.fallDir) * rp);
      place("trunk", i, pivot, rot, off.copy(base), size.set(t.dbh, 0.8 * H, t.dbh));
      place(crown, i, pivot, rot, off.copy(base).add(scl.set(0, cb + cl / 2, 0)), size.set(cw, cl, cw));
      place("plate", i, pivot, rot, off.copy(base).add(scl.set(0, -0.3, 0)), size.set(2 * rp, 0.6, 2 * rp));
      if (th < (82 * Math.PI) / 180 - 1e-6) falling.add(i);
      else falling.delete(i);
    } else {
      // The stub stays; the top falls about the break until it lies on the ground.
      const z = s.snapZ;
      const L = H - z;
      pivot.set(t.x, 0, t.z);
      place("trunk", i, pivot, rot.identity(), off.set(0, 0, 0), size.set(t.dbh, z, t.dbh));
      const rest = Math.PI / 2 + Math.asin(Math.min(1, z / Math.max(L, 1e-3)));
      const th = toppleAngle(time - s.failTime, L, rest);
      if (s.body) {
        // Thrown: a rigid body in the heavy-debris world (Spec 15 v1.2), drawn at its pose.
        pivot.set(s.body[0], s.body[1], s.body[2]);
        bodyRot(rot, s.body, s.fallDir);
        falling.delete(i);
      } else {
        pivot.set(t.x, z, t.z);
        tip(rot, th, s.fallDir);
      }
      const d = t.dbh * (1 - z / H);
      place("top", i, pivot, rot, off.set(0, 0, 0), size.set(d, 0.8 * L, d));
      place(crown, i, pivot, rot, off.set(0, Math.max(0, cb - z) + Math.min(cl, L) / 2, 0), size.set(cw, Math.min(cl, L), cw));
      if (!s.body && th < rest - 1e-6) falling.add(i);
      else falling.delete(i);
    }
    const dc = damageColors && s.dod > 0 ? TREE_DOD_COLORS[s.dod]! : 0;
    paint(crown, i, dc || LEAF[t.kind]);
    paint("trunk", i, dc || BARK);
    paint("top", i, dc || BARK);
  }

  return {
    group,
    get meshes() {
      return meshes;
    },
    setDetail(l) {
      if (l === level) return;
      level = l;
      geoms = shapesAt(l);
      if (meshes) for (const k of KEYS) meshes[k].geometry = geoms[k];
    },
    vertices() {
      if (!meshes) return 0;
      let v = 0;
      for (const k of KEYS) v += meshes[k].count * geoms[k].attributes.position!.count;
      return v;
    },
    sync(stand, time, damageColors) {
      if (!stand) {
        if (meshes) for (const k of KEYS) group.remove(meshes[k]);
        meshes = null;
        last = null;
        return;
      }
      const all = stand !== last || damageColors !== lastColors;
      if (stand !== last) build(stand);
      if (!all && stand.version === lastVersion && falling.size === 0 && !stand.leanChanged) return;
      const M = meshes!;
      // Only the changed slots' range goes to the GPU, per mesh (all of it after a rebuild).
      const posed = (i: number) => pose(stand, i, time, damageColors);
      if (all) for (let i = 0; i < stand.specs.length; i++) posed(i);
      else {
        for (const i of stand.takeViewChanges()) posed(i);
        for (const i of [...falling]) posed(i);
      }
      if (all) stand.takeViewChanges();
      last = stand;
      lastVersion = stand.version;
      lastColors = damageColors;
      for (const k of KEYS) {
        const { lo, hi } = dirty[k];
        if (hi < 0) continue;
        const im = M[k].instanceMatrix;
        im.clearUpdateRanges();
        im.addUpdateRange(lo * 16, (hi - lo + 1) * 16);
        im.needsUpdate = true;
        const ic = M[k].instanceColor;
        if (ic) {
          ic.clearUpdateRanges();
          ic.addUpdateRange(lo * 3, (hi - lo + 1) * 3);
          ic.needsUpdate = true;
        }
        dirty[k] = { lo: Infinity, hi: -1 };
      }
    },
  };
}

export type { TreeSpec };
