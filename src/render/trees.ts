/**
 * Trees (Spec 15 §Rendering, Spec 06): low-poly trunks and crowns, instanced. Standing trees lean
 * by their computed deflection; failed ones topple as a rigid body under gravity (an uprooted tree
 * about its root plate's lee edge, a snapped top about the break) and lie where they fell. Their
 * damage shows (v1.8): crowns of clumps that thin with the leaves left and break off with large
 * branches, bare limbs and stubs, pale debarked wood; stripped leaves are handed to the leaf layer.
 * Reads the sim's tree state only.
 */
import * as THREE from "three";
import { crownBase, crownLength, rootPlate } from "../core/trees/tree";
import type { TreeSpec } from "../core/trees/tree";
import { pressureZ } from "../core/trees/load";
import { upright } from "../core/trees/debris";
import type { TreeStand } from "../sim/trees";
import { grown } from "../core/math/grow";
import { FAR_SHAPES, TREE_POSES, TREE_SHAPES } from "../config/render";
import { TREES } from "../config/trees";
import { crownArea } from "../core/trees/tree";
import type { BodyView } from "./bodyView";
import { CellDraws, inCells, makeRoom, roomier } from "./cellDraws";
import { FarList } from "./farShapes";
import type { Eye } from "./farShapes";
import { ChangedSlots } from "./uploads";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** DI 27/28 DOD colors (Spec 06 damage colors, the houses' palette by severity). */
const TREE_DOD_COLORS = [0, 0xe9cf5b, 0xf08c3a, 0xe05a2e, 0xc42b3a, 0x7d2a8c] as const;
export const BARK = 0x5b4636;
export const LEAF = { hardwood: 0x4d6a30, pine: 0x2f4a2c } as const;
/** Wind-torn foliage: pale undersides turned up, bark and twigs showing (the leaves left go
 *  halfway to it at none left). */
const TORN = 0x7d7a52;
/** Bare sapwood of a debarked tree (DOD 5). */
const DEBARKED = 0xd6c8a6;
const G = 9.81;

/**
 * A rigid rod toppling about its foot from near upright: θ'' = (3g / 2L) sin θ. Tabulated in the
 * dimensionless time τ = t·√(3g/2L) from θ₀ = 0.05 rad (the lean at failure, about), to π: a top
 * turns about the break, above the ground, and goes on past level (Spec 15 v1.24).
 */
const TOPPLE: number[] = (() => {
  const out: number[] = [];
  let th = 0.05;
  let w = 0;
  const dtau = 0.01;
  while (th < Math.PI) {
    out.push(th);
    // Semi-implicit Euler, fine at this step for the view.
    w += Math.sin(th) * dtau;
    th += w * dtau;
  }
  out.push(Math.PI);
  return out;
})();

/** Angle from vertical (rad) of a rod of length L toppled for t seconds, capped at `rest`. */
export function toppleAngle(t: number, L: number, rest: number): number {
  if (t <= 0) return 0.05;
  const tau = t * Math.sqrt((3 * G) / (2 * Math.max(L, 0.5)));
  const k = tau / 0.01;
  const th = k >= TOPPLE.length - 1 ? Math.PI : TOPPLE[Math.floor(k)]! + (TOPPLE[Math.floor(k) + 1]! - TOPPLE[Math.floor(k)]!) * (k - Math.floor(k));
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
   *  the sim time, for the ones still falling; `eye`: those far from it in simpler shapes. */
  sync(stand: TreeStand | null, time: number, damageColors: boolean, bodies?: BodyView<TreeStand> | null, eye?: Eye | null): void;
  /** Leaves stripped since the last call (TREE-17): where and how much, for the leaf layer. */
  takeLeafLoss(): LeafLoss[];
  /** Draw those in view only (REND-51); until then all are drawn. */
  show(frustum: THREE.Frustum): void;
}

/** A tree's leaves lost in one redraw: its crown's centre (world, m), half-sizes (m), the crown
 *  area stripped (m²) and its kind. */
export interface LeafLoss {
  x: number;
  y: number;
  z: number;
  rw: number;
  rh: number;
  area: number;
  pine: boolean;
}

export type MeshKey = "trunk" | "top" | "hardwood" | "pine" | "plate" | "hlimbs" | "plimbs" | "farTrunk" | "farHardwood" | "farPine";
const KEYS: readonly MeshKey[] = ["trunk", "top", "hardwood", "pine", "plate", "hlimbs", "plimbs", "farTrunk", "farHardwood", "farPine"];
/** The meshes whose shapes read a tree's damage (aDmg) per part (aPart). */
const DAMAGED: readonly MeshKey[] = ["hardwood", "pine", "hlimbs", "plimbs", "farHardwood", "farPine"];
/** The parts with a simpler shape for far trees (REND-45): a tree is in the one mesh or the other. */
const FAR = { trunk: "farTrunk", hardwood: "farHardwood", pine: "farPine" } as const;
type Swapped = keyof typeof FAR;
const FULL = Object.keys(FAR) as readonly Swapped[];

/** Clumps of a unit crown (one unit wide and tall, centred): centre and size. A hardwood's four
 *  (one on top, three around), a pine's three tiers (radius, height). */
const HARD_CLUMPS = [
  { c: [0, 0.2, 0], s: [0.62, 0.6, 0.62] },
  ...[0, 1, 2].map((k) => {
    const a = (k * 2 * Math.PI) / 3 + 0.4;
    return { c: [0.2 * Math.cos(a), -0.1, 0.2 * Math.sin(a)], s: [0.6, 0.62, 0.6] };
  }),
] as const;
const PINE_TIERS = [
  { y: -0.225, r: 0.5, h: 0.55 },
  { y: 0.05, r: 0.37, h: 0.5 },
  { y: 0.275, r: 0.24, h: 0.45 },
] as const;

/** Tag every vertex of g as part `id` of its shape, scaling about `c` (the vertex shader's pivot). */
function tagged(g: THREE.BufferGeometry, c: readonly number[], id: number): THREE.BufferGeometry {
  const n = g.attributes.position!.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([c[0]!, c[1]!, c[2]!, id], i * 4);
  g.setAttribute("aPart", new THREE.BufferAttribute(a, 4));
  return g;
}

/** A limb from b to e (unit crown space), tapering r0 → r1, as an open 3-sided prism; scaled
 *  about `pivot` (its main limb's base) as part `id`. */
function limb(b: readonly number[], e: readonly number[], r0: number, r1: number, pivot: readonly number[], id: number): THREE.BufferGeometry {
  const B = new THREE.Vector3(...(b as [number, number, number]));
  const E = new THREE.Vector3(...(e as [number, number, number]));
  const len = B.distanceTo(E);
  const g = new THREE.CylinderGeometry(r1, r0, len, 3, 1, true);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), E.clone().sub(B).normalize()));
  g.translate(B.x, B.y, B.z);
  return tagged(g, pivot, id);
}

/** The bare limbs of a hardwood: one to each clump with a fork; of a pine: spokes in each tier
 *  and the leader. */
function limbShapes(): { hard: THREE.BufferGeometry; pine: THREE.BufferGeometry } {
  const base = [0, -0.45, 0];
  const hard: THREE.BufferGeometry[] = [limb(base, [0, 0.45, 0], 0.03, 0.008, base, 0), limb([0, 0.1, 0], [0.12, 0.38, 0.05], 0.015, 0.005, base, 0)];
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * Math.PI) / 3 + 0.4;
    const tip = [0.38 * Math.cos(a), 0.08, 0.38 * Math.sin(a)];
    const mid = [0.16 * Math.cos(a), -0.2, 0.16 * Math.sin(a)];
    hard.push(limb(base, tip, 0.028, 0.008, base, k + 1));
    hard.push(limb(mid, [0.3 * Math.cos(a + 0.6), 0.3, 0.3 * Math.sin(a + 0.6)], 0.014, 0.005, base, k + 1));
  }
  const pine: THREE.BufferGeometry[] = [limb([0, 0.1, 0], [0, 0.5, 0], 0.02, 0.006, [0, 0.1, 0], 2)];
  PINE_TIERS.forEach((t, k) => {
    const y = t.y - t.h / 2 + 0.08;
    for (let j = 0; j < 3; j++) {
      const a = (j * 2 * Math.PI) / 3 + k;
      pine.push(limb([0, y, 0], [0.9 * t.r * Math.cos(a), y - 0.06, 0.9 * t.r * Math.sin(a)], 0.016, 0.005, [0, y, 0], k));
    }
  });
  return { hard: mergeGeometries(hard)!, pine: mergeGeometries(pine)! };
}

/** Unit shapes at a detail level: the trunk tapers from DBH at the ground toward the top (drawn
 *  to 0.8 H, inside the crown), with its top cap and no bottom (in the ground; a thrown top keeps
 *  both); crowns are clumps (hardwood) and tiers (pine) one unit tall, centred, or at the lowest
 *  level one blob each (v1.8). */
function nearShapes(level: number): Record<Exclude<MeshKey, (typeof FAR)[Swapped]>, THREE.BufferGeometry> {
  const lv = Math.max(0, Math.min(TREE_SHAPES.length - 1, level));
  const d = TREE_SHAPES[lv]!;
  const top = new THREE.CylinderGeometry(0.1, 0.5, 1, d.trunkSides, 1).translate(0, 0.5, 0);
  const cap = new THREE.CircleGeometry(0.1, d.trunkSides).rotateX(-Math.PI / 2).translate(0, 0.5, 0);
  // (the circle starts at +x, the cylinder at +z: turn the cap to share its corners)
  cap.rotateY(-Math.PI / 2);
  const trunk = mergeGeometries([new THREE.CylinderGeometry(0.1, 0.5, 1, d.trunkSides, 1, true), cap])!.translate(0, 0.5, 0);
  const clumped = lv > 0;
  const hardwood = clumped
    ? mergeGeometries(HARD_CLUMPS.map((k, i) => tagged(new THREE.OctahedronGeometry(0.5, 0).scale(k.s[0], k.s[1], k.s[2]).translate(k.c[0], k.c[1], k.c[2]), k.c, i)))!
    : tagged(new THREE.OctahedronGeometry(0.5, 0), [0, 0, 0], -1);
  const pine = clumped
    ? mergeGeometries(PINE_TIERS.map((t, i) => tagged(new THREE.ConeGeometry(t.r, t.h, d.pineSides, 1, i > 0).translate(0, t.y, 0), [0, t.y, 0], i)).map((g) => g.toNonIndexed()))!
    : tagged(new THREE.ConeGeometry(0.5, 1, d.pineSides), [0, 0, 0], -1);
  const limbs = limbShapes();
  return { trunk, top, hardwood, pine, plate: new THREE.CylinderGeometry(0.5, 0.42, 1, d.plateSides), hlimbs: limbs.hard, plimbs: limbs.pine };
}

/** The far trees' shapes are the lowest level's at every level: a crown in one piece covers what the clumps do, to 4% of its outline. */
function shapes(level: number): Record<MeshKey, THREE.BufferGeometry> {
  const far = nearShapes(0);
  return { ...nearShapes(level), farTrunk: far.trunk, farHardwood: far.hardwood, farPine: far.pine };
}

/** A part's scale from the tree's damage, in the vertex shader (decision 26). aDmg: x the crown
 *  area left × leaves left, y the broken-off parts (bits), z the share of clumps still on. A crown
 *  part scales its area to x / z (one blob: x); a gone clump to nothing; a gone limb to a stub. */
function damageMaterial(limbs: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aPart;\nattribute vec3 aDmg;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float gone = aPart.w < 0.0 ? 0.0 : mod(floor(aDmg.y / exp2(aPart.w)), 2.0);
        ${limbs ? "float sc = gone > 0.5 ? 0.2 : 1.0;" : "float sc = gone > 0.5 ? 0.0 : sqrt(clamp(aPart.w < 0.0 ? aDmg.x : aDmg.x / max(aDmg.z, 1e-3), 0.0, 1.0));"}
        transformed = aPart.xyz + (transformed - aPart.xyz) * sc;`,
      );
  };
  m.customProgramCacheKey = () => (limbs ? "tree-limbs" : "tree-crown");
  return m;
}

export function createTreeLayer(): TreeLayer {
  const group = new THREE.Group();
  const byLevel = new Map<number, Record<MeshKey, THREE.BufferGeometry>>();
  const shapesAt = (level: number) => byLevel.get(level) ?? byLevel.set(level, shapes(level)).get(level)!;
  let level = TREE_SHAPES.length - 1;
  let geoms = shapesAt(level);
  let meshes: Record<MeshKey, THREE.InstancedMesh> | null = null;
  let cells: Record<MeshKey, CellDraws> | null = null;
  // Each mesh draws only the trees with that part (v1.6): a tree's slot in each mesh (−1: none).
  // Trunks and crowns by kind in the order of the cells (REND-51), fixed, and the same slot in the simpler shape (REND-45): of no
  // size in the one it isn't drawn in. A broken top, a root plate and bare limbs on demand, once a tree fails that way.
  const per = <T,>(f: () => T) => Object.fromEntries(KEYS.map((k) => [k, f()])) as Record<MeshKey, T>;
  const slot: Record<MeshKey, Int32Array> = per(() => new Int32Array(0));
  /** Slots given out, and how many trees each mesh draws of those. */
  const used: Record<MeshKey, number> = per(() => 0);
  const drawn: Record<MeshKey, number> = per(() => 0);
  let distance = new FarList(0, () => ({ x: 0, z: 0 }));
  // The slots written since the last upload, per mesh (REND-38).
  const dirty: Record<MeshKey, ChangedSlots> = per(() => new ChangedSlots());
  // Each tree's damage for its crown and limbs (aDmg), per damaged mesh's slots.
  const dmg: Partial<Record<MeshKey, THREE.InstancedBufferAttribute>> = {};
  // Leaves left as last drawn, and the losses since the leaf layer last took them.
  let leafDrawn = new Float32Array(0);
  /** Trees that moved and aren't posed anew yet (REND-53), the longest waiting first: those not looked at since; those whose move shows, for the next
   *  turn; those whose move didn't show from where the camera was. */
  const late = new Set<number>();
  const due = new Set<number>();
  const small = new Set<number>();
  /** Pictures since the last turn; where the camera was last; and how many of `small` weren't looked at from there. */
  let waited = 0;
  let from: Eye | null = null;
  let unseen = 0;
  /** How each was drawn: how far its crown leaned east and south (m), its damage, its leaves. */
  let as = new Float32Array(0);
  /** Trees that have their slots. */
  let known = 0;
  let losses: LeafLoss[] = [];
  let last: TreeStand | null = null;
  let bodies: BodyView<TreeStand> | null = null;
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
  const leafColor = new THREE.Color();
  const torn = new THREE.Color(TORN);
  const up = new THREE.Vector3(0, 1, 0);

  function clear(): void {
    if (cells) for (const k of KEYS) cells[k].dispose();
    meshes = cells = null;
  }

  function build(stand: TreeStand, eye: Eye | null): void {
    clear();
    const n = stand.specs.length;
    losses = [];
    for (const k of KEYS) {
      slot[k] = new Int32Array(0);
      used[k] = drawn[k] = 0;
    }
    leafDrawn = new Float32Array(0);
    as = new Float32Array(0);
    known = 0;
    distance = new FarList(0, (i) => stand.specs[i]!);
    const pines = stand.specs.reduce((m, t) => m + Number(t.kind === "pine"), 0);
    const mk = (k: MeshKey, c: number, cap: number) => {
      const damaged = DAMAGED.includes(k);
      const mat = damaged ? damageMaterial(k === "hlimbs" || k === "plimbs") : new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
      if (damaged) {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(cap, 1) * 3), 3);
        a.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < Math.max(cap, 1); i++) a.setXYZ(i, 1, 0, 1);
        dmg[k] = a;
        geoms[k].setAttribute("aDmg", a);
      }
      const mesh = new THREE.InstancedMesh(geoms[k], mat, Math.max(cap, 1));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (let i = 0; i < cap; i++) {
        mesh.setMatrixAt(i, zero);
        mesh.setColorAt(i, color.setHex(c));
      }
      mesh.name = k;
      mesh.count = 0;
      mesh.castShadow = true;
      group.add(mesh);
      return mesh;
    };
    meshes = {
      trunk: mk("trunk", BARK, n), top: mk("top", BARK, n), hardwood: mk("hardwood", LEAF.hardwood, n - pines), pine: mk("pine", LEAF.pine, pines), plate: mk("plate", 0x6b5640, n),
      hlimbs: mk("hlimbs", BARK, n - pines), plimbs: mk("plimbs", BARK, pines),
      farTrunk: mk("farTrunk", BARK, n), farHardwood: mk("farHardwood", LEAF.hardwood, n - pines), farPine: mk("farPine", LEAF.pine, pines),
    };
    cells = Object.fromEntries(KEYS.map((k) => [k, new CellDraws(meshes![k], [0])])) as Record<MeshKey, CellDraws>;
    falling.clear();
    extend(stand, eye);
  }

  /** The trees from number `known` on get their slots: all at first, later those of a generated town's tiles that joined. */
  function extend(stand: TreeStand, eye: Eye | null): void {
    const n = stand.specs.length;
    for (const k of KEYS) slot[k] = grown(slot[k], n, -1);
    leafDrawn = grown(leafDrawn, n, 1);
    as = grown(as, 4 * n);
    distance.grow(n, eye);
    const { order, from } = inCells(n - known, (i) => stand.specs[known + i]!);
    /** Where each cell's trunks and crowns begin. */
    const starts: Record<Swapped, number[]> = { trunk: [], hardwood: [], pine: [] };
    let cell = 0;
    order.forEach((o, r) => {
      const i = known + o;
      if (r === from[cell]) {
        for (const k of FULL) starts[k].push(used[k]);
        cell++;
      }
      const kind = stand.specs[i]!.kind === "pine" ? "pine" : "hardwood";
      for (const k of ["trunk", kind] as const) {
        slot[k][i] = slot[FAR[k]][i] = used[k]++;
        drawn[shapeOf(k, i)]++;
      }
    });
    for (const f of FULL) {
      starts[f].push(used[f]);
      used[FAR[f]] = used[f];
      for (const k of [f, FAR[f]]) {
        room(k, used[k]);
        meshes![k].count = used[k];
        // (A cell without pines has no slots among them.)
        cells![k].add([...new Set(starts[f])]);
      }
    }
    known = n;
  }

  /** Room for `n` trees in mesh k. */
  function room(k: MeshKey, n: number): void {
    if (!makeRoom(meshes![k], n, cells![k])) return;
    const a = dmg[k];
    if (!a) return;
    const b = (dmg[k] = roomier(a, n));
    for (let i = a.count; i < b.count; i++) b.setXYZ(i, 1, 0, 1);
    geoms[k].setAttribute("aDmg", b);
  }

  /** Tree i's slot in mesh k, made on demand for a top or a root plate. */
  function slotOf(k: MeshKey, i: number): number {
    let s = slot[k][i]!;
    if (s < 0) {
      s = slot[k][i] = used[k]++;
      room(k, used[k]);
      meshes![k].count = used[k];
      drawn[k]++;
    }
    dirty[k].add(s);
    return s;
  }

  /** The mesh that draws part k of tree i. */
  function shapeOf(k: MeshKey, i: number): MeshKey {
    return distance.far[i] ? (FAR[k as Swapped] ?? k) : k;
  }

  /** Tree i, just become near or far, from the one shape to the other: its slot there gets all of it, and its slot here is of no size. */
  function cross(i: number, kind: "pine" | "hardwood"): void {
    for (const k of ["trunk", kind] as const) {
      const [from, to] = distance.far[i] ? [k, FAR[k]] : [FAR[k], k];
      const s = slot[k][i]!;
      const [a, b] = [meshes![from], meshes![to]];
      (b.instanceMatrix.array as Float32Array).set(a.instanceMatrix.array.subarray(16 * s, 16 * s + 16), 16 * s);
      (b.instanceColor!.array as Float32Array).set(a.instanceColor!.array.subarray(3 * s, 3 * s + 3), 3 * s);
      if (dmg[from]) (dmg[to]!.array as Float32Array).set(dmg[from].array.subarray(3 * s, 3 * s + 3), 3 * s);
      a.setMatrixAt(s, zero);
      dirty[to].add(s);
      dirty[from].add(s);
      drawn[from]--;
      drawn[to]++;
    }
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

  /** A tree's damage as its crown and limbs draw it (TREE-16). */
  const D = { area: 1, mask: 0, share: 1, damaged: false };
  function damageOf(t: TreeSpec, s: TreeStand["states"][number]): typeof D {
    const n = t.kind === "pine" ? PINE_TIERS.length : HARD_CLUMPS.length;
    const debarked = s.dod >= 5;
    // Large branches (DOD 2) take one clump: a side clump of a hardwood, a lower tier of a pine.
    const branches = s.crownLeft <= 1 - TREES.branchLoss + 1e-6;
    const gone = branches ? (t.kind === "pine" ? (t.seed >>> 3) % 2 : 1 + ((t.seed >>> 3) % 3)) : -1;
    D.mask = debarked ? (1 << n) - 1 : gone >= 0 ? 1 << gone : 0;
    D.share = debarked ? 0 : (n - (gone >= 0 ? 1 : 0)) / n;
    D.area = debarked ? 0 : s.crownLeft * s.leafLeft;
    D.damaged = debarked || s.leafLeft < 1 || s.crownLeft < 1;
    return D;
  }

  function setDmg(k: MeshKey, i: number, d: typeof D): void {
    dmg[k]!.setXYZ(slotOf(k, i), d.area, d.mask, d.share);
  }

  /** Place the crown, and the bare limbs if the tree is damaged, with the same transform. */
  function placeCrown(crown: MeshKey, limbs: MeshKey, i: number, pivot: THREE.Vector3, rot: THREE.Quaternion, off: THREE.Vector3, size: THREE.Vector3, d: typeof D): void {
    place(crown, i, pivot, rot, off, size);
    setDmg(crown, i, d);
    if (d.damaged) {
      place(limbs, i, pivot, rot, off, size);
      setDmg(limbs, i, d);
    }
  }

  /** How far tree i is from the eye (m). */
  function awayFrom(stand: TreeStand, i: number, eye: Eye | null): number {
    const t = stand.specs[i]!;
    return eye ? Math.sqrt((t.x - eye.x) ** 2 + eye.y ** 2 + (t.z - eye.z) ** 2) : 0;
  }
  /** Is the camera somewhere else than when they were last looked at? */
  function came(eye: Eye | null): boolean {
    return small.size > 0 && (!from || !eye || from.x !== eye.x || from.y !== eye.y || from.z !== eye.z || from.far !== eye.far);
  }
  /** Would tree i look different if it were posed anew (REND-53)? */
  function shows(stand: TreeStand, i: number, eye: Eye | null): boolean {
    const s = stand.states[i]!;
    if (!eye || s.mode !== "standing" || s.dod !== as[4 * i + 2] || Math.fround(s.leafLeft) !== as[4 * i + 3]) return true;
    const t = stand.specs[i]!;
    // Its top's way since, and how large that is in the picture: FAR_SHAPES.size covers FAR_SHAPES.pixels at `eye.far`.
    const way = (Math.sqrt((s.lean * Math.cos(s.leanDir) - as[4 * i]!) ** 2 + (s.lean * Math.sin(s.leanDir) - as[4 * i + 1]!) ** 2) * t.height) / pressureZ(t);
    return (way / FAR_SHAPES.size) * FAR_SHAPES.pixels * eye.far >= TREE_POSES.pixels * awayFrom(stand, i, eye);
  }

  function pose(stand: TreeStand, i: number, time: number, damageColors: boolean, emit: boolean): void {
    const t = stand.specs[i]!;
    const s = stand.states[i]!;
    // (On its way between two states, REND-40.)
    const body = s.body && (bodies?.at(i) ?? s.body);
    const crown = shapeOf(t.kind === "pine" ? "pine" : "hardwood", i);
    const limbs: MeshKey = t.kind === "pine" ? "plimbs" : "hlimbs";
    const H = t.height;
    const cl = crownLength(t);
    const cb = crownBase(t);
    // The crown's clumps thin and break off in the vertex shader (v1.8): its full size here.
    const cw = t.crownWidth;
    const d = damageOf(t, s);
    const off = new THREE.Vector3();
    const size = new THREE.Vector3();
    const pivot = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    hide("top", i);
    hide("plate", i);
    hide(limbs, i);
    if (s.mode === "standing") {
      pivot.set(t.x, 0, t.z);
      tip(rot, Math.atan2(s.lean, pressureZ(t)), s.leanDir);
      place(shapeOf("trunk", i), i, pivot, rot, off.set(0, 0, 0), size.set(t.dbh, 0.8 * H, t.dbh));
      placeCrown(crown, limbs, i, pivot, rot, off.set(0, cb + cl / 2, 0), size.set(cw, cl, cw), d);
    } else if (s.mode === "uprooted" && body) {
      // A rigid body in the heavy-debris world (Spec 15 v1.2): drawn at its pose.
      bodyRot(rot, body, s.fallDir);
      pivot.set(body[0], body[1], body[2]);
      const rp = rootPlate(t);
      place(shapeOf("trunk", i), i, pivot, rot, off.set(0, 0, 0), size.set(t.dbh, 0.8 * H, t.dbh));
      placeCrown(crown, limbs, i, pivot, rot, off.set(0, cb + cl / 2, 0), size.set(cw, cl, cw), d);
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
      place(shapeOf("trunk", i), i, pivot, rot, off.copy(base), size.set(t.dbh, 0.8 * H, t.dbh));
      placeCrown(crown, limbs, i, pivot, rot, off.copy(base).add(scl.set(0, cb + cl / 2, 0)), size.set(cw, cl, cw), d);
      place("plate", i, pivot, rot, off.copy(base).add(scl.set(0, -0.3, 0)), size.set(2 * rp, 0.6, 2 * rp));
      if (th < (82 * Math.PI) / 180 - 1e-6) falling.add(i);
      else falling.delete(i);
    } else {
      // The stub stays; the top falls about the break until its tip is on the ground, or it hangs down the stub if it is shorter than that.
      const z = s.snapZ;
      const L = H - z;
      pivot.set(t.x, 0, t.z);
      place(shapeOf("trunk", i), i, pivot, rot.identity(), off.set(0, 0, 0), size.set(t.dbh, z, t.dbh));
      const rest = Math.PI / 2 + Math.asin(Math.min(1, z / Math.max(L, 1e-3)));
      const th = toppleAngle(time - s.failTime, L, rest);
      if (body) {
        // Thrown: a rigid body in the heavy-debris world (Spec 15 v1.2), drawn at its pose.
        pivot.set(body[0], body[1], body[2]);
        bodyRot(rot, body, s.fallDir);
        falling.delete(i);
      } else {
        pivot.set(t.x, z, t.z);
        tip(rot, th, s.fallDir);
      }
      const dt = t.dbh * (1 - z / H);
      place("top", i, pivot, rot, off.set(0, 0, 0), size.set(dt, 0.8 * L, dt));
      placeCrown(crown, limbs, i, pivot, rot, off.set(0, Math.max(0, cb - z) + Math.min(cl, L) / 2, 0), size.set(cw, Math.min(cl, L), cw), d);
      if (!s.body && th < rest - 1e-6) falling.add(i);
      else falling.delete(i);
    }
    const dc = damageColors && s.dod > 0 ? TREE_DOD_COLORS[s.dod]! : 0;
    const wood = s.dod >= 5 ? DEBARKED : BARK;
    paint(crown, i, dc || leafColor.setHex(LEAF[t.kind]).lerp(torn, 0.5 * (1 - s.leafLeft)).getHex());
    paint(shapeOf("trunk", i), i, dc || wood);
    paint("top", i, dc || wood);
    paint(limbs, i, dc || wood);
    // Leaves stripped since last drawn go to the leaf layer (TREE-17), from the crown's centre.
    if (emit && s.leafLeft < leafDrawn[i]! - 1e-6) {
      meshes![crown].getMatrixAt(slot[crown][i]!, m);
      const e = m.elements;
      losses.push({ x: e[12]!, y: e[13]!, z: e[14]!, rw: cw / 2, rh: cl / 2, area: (leafDrawn[i]! - s.leafLeft) * crownArea(t), pine: t.kind === "pine" });
    }
    leafDrawn[i] = s.leafLeft;
    as.set([s.lean * Math.cos(s.leanDir), s.lean * Math.sin(s.leanDir), s.dod, s.leafLeft], 4 * i);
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
      for (const k of DAMAGED) if (dmg[k]) geoms[k].setAttribute("aDmg", dmg[k]!);
      if (meshes) for (const k of KEYS) meshes[k].geometry = geoms[k];
    },
    takeLeafLoss() {
      const out = losses;
      losses = [];
      return out;
    },
    vertices() {
      if (!meshes) return 0;
      let v = 0;
      for (const k of KEYS) v += drawn[k] * geoms[k].attributes.position!.count;
      return v;
    },
    sync(stand, time, damageColors, view = null, eye = null) {
      bodies = view;
      if (!stand) {
        clear();
        last = null;
        return;
      }
      const all = stand !== last || damageColors !== lastColors;
      if (stand !== last) build(stand, eye);
      const had = known;
      if (stand.specs.length > had) extend(stand, eye);
      const crossed = distance.crossed(eye, FAR_SHAPES.trees);
      for (const i of crossed) cross(i, stand.specs[i]!.kind === "pine" ? "pine" : "hardwood");
      if (!all && known === had && !crossed.length && stand.version === lastVersion && falling.size === 0 && !bodies?.moving.size && !stand.leanChanged && !late.size && !due.size && !unseen && !came(eye)) return;
      const M = meshes!;
      const posed = (i: number) => {
        for (const l of [late, due, small]) l.delete(i);
        pose(stand, i, time, damageColors, !all);
      };
      if (all) {
        for (const l of [late, due, small]) l.clear();
        unseen = 0;
        for (let i = 0; i < stand.specs.length; i++) posed(i);
      } else {
        for (let i = had; i < known; i++) posed(i);
        for (const l of [stand.takeViewChanges(), [...falling], bodies?.moving ?? []])
          for (const i of l) {
            if (awayFrom(stand, i, eye) <= TREE_POSES.near && shows(stand, i, eye)) posed(i);
            else if (!due.has(i)) late.add(i);
          }
        const look = (at: Set<number>, n: number) => {
          for (const i of at) {
            if (n-- <= 0) break;
            at.delete(i);
            (shows(stand, i, eye) ? due : small).add(i);
          }
        };
        if (came(eye)) unseen = small.size;
        from = eye && { ...eye };
        const again = Math.min(unseen, TREE_POSES.look);
        unseen -= again;
        look(small, again);
        // (All that wait are looked at by the turn, some at every picture.)
        look(late, Math.ceil(late.size / (TREE_POSES.every - waited)));
        if (++waited >= TREE_POSES.every) {
          waited = 0;
          let n: number = TREE_POSES.most;
          for (const i of due) {
            if (n-- <= 0) break;
            posed(i);
          }
        }
      }
      if (all) stand.takeViewChanges();
      last = stand;
      lastVersion = stand.version;
      lastColors = damageColors;
      for (const k of KEYS) cells![k].wrote(dirty[k].mark(M[k].instanceMatrix, M[k].instanceColor, dmg[k]));
    },
    show(frustum) {
      if (cells) for (const k of KEYS) cells[k].show(frustum);
    },
  };
}

export type { TreeSpec };
