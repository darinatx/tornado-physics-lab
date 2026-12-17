/**
 * Detailed houses in town (Spec 09 slice B): every member of every detailed house, drawn from
 * the sim's member poses. Reads the DetailView; never writes sim state. Intact houses are
 * placed once; afterwards only members whose pose changed are rewritten.
 */
import * as THREE from "three";
import type { MemberKind } from "../core/structure/framing";
import type { DetailView } from "../sim/detailBackend";
import { DOD_COLORS } from "./houses";

type SlotKey = MemberKind | "tri" | "triM" | "triGlass" | "brick";
/** Masonry (Spec 14): veneer and chimney courses, drawn with a brick pattern. */
const BRICK_KINDS = new Set<MemberKind>(["veneer", "chimney"]);

/**
 * Brick and mortar in world space (Spec 14 rendering): running bond, modular brick (203 mm by
 * 57 mm with 10 mm joints), so the pattern stays brick-sized on any panel and follows a piece
 * as it falls. The instance color is the brick's.
 */
function brickMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBrickP;\nvarying vec3 vBrickN;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
#ifdef USE_INSTANCING
  vBrickP = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  vBrickN = normalize(mat3(instanceMatrix) * objectNormal);
#else
  vBrickP = transformed;
  vBrickN = objectNormal;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBrickP;\nvarying vec3 vBrickN;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  {
    vec3 n = abs(normalize(vBrickN));
    // Along the face: the horizontal axis it runs on (tops of courses show the bed).
    float u = n.x > n.z ? vBrickP.z : vBrickP.x;
    float v = n.y > 0.7 ? (n.x > n.z ? vBrickP.x : vBrickP.z) : vBrickP.y;
    float course = floor(v / 0.067);
    float bed = fract(v / 0.067);
    float head = fract((u + mod(course, 2.0) * 0.1065) / 0.213);
    // 10 mm joints: 15% of a course, 4.7% of a brick's length (half on each side).
    // Far off, joints finer than a pixel fade to the wall's average (no shimmer).
    float fb = 1.0 - smoothstep(0.15, 0.4, fwidth(v / 0.067));
    float fh = 1.0 - smoothstep(0.15, 0.4, fwidth(u / 0.213));
    float mortar = max((1.0 - smoothstep(0.06, 0.09, min(bed, 1.0 - bed))) * fb, (1.0 - smoothstep(0.018, 0.03, min(head, 1.0 - head))) * fh);
    mortar = mix(mortar, 0.18, 1.0 - fb * fh);
    // A little variation brick to brick.
    float k = fract(sin(dot(vec2(course, floor((u + mod(course, 2.0) * 0.1065) / 0.213)), vec2(12.9898, 78.233))) * 43758.5453);
    vec3 brick = diffuseColor.rgb * (0.85 + 0.3 * mix(0.5, k, fb * fh));
    diffuseColor.rgb = mix(brick, vec3(0.72, 0.70, 0.66), mortar);
  }`,
      );
  };
  return mat;
}
const BOX_KINDS: MemberKind[] = [
  "wallFrame", "sillPlate", "gableFrame", "partition", "door", "drywall", "wallSheet", "siding", "trim", "pane", "garageDoor", "rafterPair", "roofSheet", "roofShingle", "ceiling", "fascia",
  // Spec 14 (level 2).
  "porchRoof", "porchBeam", "porchPost", "groundSlab", "gutter", "downspout", "condenser", "fencePost", "fencePanel",
  // Contents (Spec 14 v1.3).
  "cabinet", "appliance", "furniture", "mattress", "fixture", "contentBox",
];

/** Unit right-triangle prism (as the lab's): right angle at the origin, legs +x (−x mirrored) and +y. */
function triGeometry(mirror: boolean): THREE.BufferGeometry {
  const sx = mirror ? -1 : 1;
  const g = new THREE.BufferGeometry();
  const v = [0, 0, -0.5, sx, 0, -0.5, 0, 1, -0.5, 0, 0, 0.5, sx, 0, 0.5, 0, 1, 0.5];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  const idx = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5];
  if (mirror) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Slot {
  key: SlotKey;
  index: number;
  member: number;
  shape: number;
}

/** Per-member view style (the lab, Spec 13): hidden (cutaway) and/or a color (utilization). */
export type MemberStyle = (house: number, member: number) => { hidden?: boolean; color?: number } | null;

export interface DetailLayer {
  group: THREE.Group;
  /** With damage colors on, the outer finish (siding, shingles) takes the house's DOD color,
   *  as the component houses do; bare sheathing and framing keep their materials. */
  sync(view: DetailView, damageColors?: boolean): void;
  /** Set a member style (null: none); it is applied on the next `restyle`. */
  setStyle(style: MemberStyle | null): void;
  /** Rewrite every member with the current style (view only). */
  restyle(view: DetailView): void;
  /** The member an instance of one of the layer's meshes draws. */
  memberAt(mesh: THREE.Object3D, instanceId: number): { house: number; member: number } | null;
}

const TINTED = new Set<string>(["siding", "roofShingle"]);

export function createDetailLayer(): DetailLayer {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const tri = triGeometry(false);
  const triM = triGeometry(true);
  const glass = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.7 });
  const meshes = new Map<SlotKey, THREE.InstancedMesh>();
  const used = new Map<SlotKey, number>();
  const free = new Map<SlotKey, number[]>();
  /** House → its slots, and the view version its members were last written at. */
  const houses = new Map<number, { slots: Slot[]; seen: number; tint: number }>();
  let lastVersion = -1;
  let lastColors = false;
  /** The view drawn last: a new sim (the lab's rebuild) has its own, numbered from 0 again. */
  let lastView: DetailView | null = null;
  const m4 = new THREE.Matrix4();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const sq = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const off = new THREE.Vector3();
  const color = new THREE.Color();
  /** Mesh key → instance index → the member it draws. */
  const owners = new Map<SlotKey, ({ house: number; member: number } | null)[]>();
  const keyOf = new Map<THREE.Object3D, SlotKey>();
  let style: MemberStyle | null = null;
  let styled = false;

  function meshFor(key: SlotKey, need: number): THREE.InstancedMesh {
    let mesh = meshes.get(key);
    if (mesh && mesh.instanceMatrix.count >= need) return mesh;
    // Grow (double) and copy what's there.
    const cap = Math.max(need, (mesh?.instanceMatrix.count ?? 512) * 2);
    const geo = key === "tri" || key === "triGlass" ? tri : key === "triM" ? triM : box;
    const mat = key === "pane" || key === "triGlass" ? glass() : key === "brick" ? brickMaterial() : new THREE.MeshLambertMaterial();
    const next = new THREE.InstancedMesh(geo, mat, cap);
    next.frustumCulled = false;
    next.setColorAt(0, color.setHex(0xffffff));
    for (let i = 0; i < cap; i++) next.setMatrixAt(i, zero);
    if (mesh) {
      next.instanceMatrix.array.set(mesh.instanceMatrix.array as Float32Array);
      if (mesh.instanceColor && next.instanceColor) next.instanceColor.array.set(mesh.instanceColor.array as Float32Array);
      group.remove(mesh);
      mesh.dispose();
    }
    next.count = used.get(key) ?? 0;
    group.add(next);
    meshes.set(key, next);
    if (mesh) keyOf.delete(mesh);
    keyOf.set(next, key);
    return next;
  }

  function alloc(key: SlotKey): number {
    const f = free.get(key);
    if (f?.length) return f.pop()!;
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    const mesh = meshFor(key, n + 1);
    mesh.count = n + 1;
    return n;
  }

  function write(view: DetailView, houseIndex: number, s: Slot): void {
    const h = view.houses.get(houseIndex)!;
    const mesh = meshes.get(s.key)!;
    const o = s.member * 7;
    const p = h.poses;
    if (p[o + 1]! < -1000 || (style && style(houseIndex, s.member)?.hidden)) {
      mesh.setMatrixAt(s.index, zero); // gone (left the area)
      return;
    }
    const sh = h.framing.members[s.member]!.shapes[s.shape]!;
    quat.set(p[o + 3]!, p[o + 4]!, p[o + 5]!, p[o + 6]!);
    off.set(sh.pos.x, sh.pos.y, sh.pos.z).applyQuaternion(quat);
    pos.set(p[o]! + off.x, p[o + 1]! + off.y, p[o + 2]! + off.z);
    sq.set(sh.q[0], sh.q[1], sh.q[2], sh.q[3]);
    scl.set(sh.size[0], sh.size[1], sh.size[2]);
    mesh.setMatrixAt(s.index, m4.compose(pos, quat.multiply(sq), scl));
  }

  return {
    group,
    setStyle(s) {
      if (!s && !style) return;
      style = s;
    },
    restyle(view) {
      if (!style && !styled) return;
      styled = !!style;
      const touched = new Set<SlotKey>();
      for (const [i, mine] of houses) {
        const h = view.houses.get(i);
        if (!h) continue;
        for (const s of mine.slots) {
          write(view, i, s);
          const m = h.framing.members[s.member]!;
          const c = style?.(i, s.member)?.color;
          meshes.get(s.key)!.setColorAt(s.index, color.setHex(c ?? (mine.tint >= 0 && TINTED.has(m.kind) ? mine.tint : m.color)));
          touched.add(s.key);
        }
      }
      for (const k of touched) {
        const mesh = meshes.get(k)!;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
    memberAt(mesh, instanceId) {
      const key = keyOf.get(mesh);
      return key ? (owners.get(key)?.[instanceId] ?? null) : null;
    },
    sync(view, damageColors = false) {
      if (view !== lastView) {
        // Another sim's houses: free every slot, so nothing of the old run is drawn.
        for (const [, h] of houses)
          for (const sl of h.slots) {
            meshes.get(sl.key)!.setMatrixAt(sl.index, zero);
            (free.get(sl.key) ?? free.set(sl.key, []).get(sl.key)!).push(sl.index);
            owners.get(sl.key)![sl.index] = null;
            meshes.get(sl.key)!.instanceMatrix.needsUpdate = true;
          }
        houses.clear();
        lastView = view;
        lastVersion = -1;
      }
      const colorsChanged = damageColors !== lastColors;
      lastColors = damageColors;
      const touched = new Set<SlotKey>();
      // Damage tint: rewrite a house's finish colors when its tint changes.
      for (const [i, mine] of houses) {
        const h = view.houses.get(i);
        if (!h) continue;
        const dod = h.building.dod;
        const tint = damageColors && dod > 0 ? DOD_COLORS[dod]! : -1;
        if (tint === mine.tint && !colorsChanged) continue;
        mine.tint = tint;
        for (const s of mine.slots) {
          const m = h.framing.members[s.member]!;
          if (!TINTED.has(m.kind)) continue;
          meshes.get(s.key)!.setColorAt(s.index, color.setHex(tint >= 0 ? tint : m.color));
          touched.add(s.key);
        }
      }
      if (view.version === lastVersion && !touched.size) return;
      lastVersion = view.version;
      // Houses no longer detailed: free their slots.
      for (const [i, h] of houses) {
        if (view.houses.has(i)) continue;
        for (const s of h.slots) {
          meshes.get(s.key)!.setMatrixAt(s.index, zero);
          (free.get(s.key) ?? free.set(s.key, []).get(s.key)!).push(s.index);
          owners.get(s.key)![s.index] = null;
          touched.add(s.key);
        }
        houses.delete(i);
      }
      for (const [i, h] of view.houses) {
        let mine = houses.get(i);
        if (!mine) {
          // New house: a slot per member shape.
          const slots: Slot[] = [];
          h.framing.members.forEach((m, mi) =>
            m.shapes.forEach((sh, si) => {
              const key: SlotKey = sh.tri ? (m.kind === "pane" ? "triGlass" : sh.tri.mirror ? "triM" : "tri") : BRICK_KINDS.has(m.kind) ? "brick" : BOX_KINDS.includes(m.kind) ? m.kind : "wallSheet";
              const index = alloc(key);
              meshes.get(key)!.setColorAt(index, color.setHex(m.color));
              (owners.get(key) ?? owners.set(key, []).get(key)!)[index] = { house: i, member: mi };
              slots.push({ key, index, member: mi, shape: si });
              touched.add(key);
            }),
          );
          mine = { slots, seen: -1, tint: -1 };
          houses.set(i, mine);
          for (const s of slots) write(view, i, s);
          mine.seen = view.houseVersion.get(i) ?? 0;
          continue;
        }
        const v = view.houseVersion.get(i) ?? 0;
        if (v === mine.seen) continue;
        // Members whose pose changed since this house was last written.
        const stamp = view.stamps.get(i)!;
        for (const s of mine.slots) {
          if (stamp[s.member]! <= mine.seen) continue;
          write(view, i, s);
          touched.add(s.key);
        }
        mine.seen = v;
      }
      for (const k of touched) {
        const mesh = meshes.get(k)!;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
