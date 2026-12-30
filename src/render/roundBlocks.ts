/**
 * Grain bins and tower silos (Spec 25, Drawing): the faces of the solid the debris meets (`round.ts`), as they are now, standing or where the
 * loose body is. One mesh a layer, with a fixed run of triangles for each; rings, doors, ribs and hoops are painted on by the shader.
 */
import * as THREE from "three";
import { FARMS } from "../config/farms";
import { blockRoofColor, blockWallColor } from "../core/blocks/pieces";
import { equivalentHouseDod } from "../core/blocks/rating";
import { bodyFaces, facesOf, heapTop, isBin, isRound, roofOn, roundPlanes, ROUND_ROOF, sideAngle } from "../core/blocks/round";
import type { RoundFace } from "../core/blocks/round";
import { blockToWorld } from "../core/blocks/layout";
import type { BlockBuilding } from "../core/blocks/types";
import type { Vec3 } from "../core/math/vec";
import { DOD_COLORS } from "./houses";
import { ChangedSlots } from "./uploads";

/** What the shader paints on a face. */
export const SKIN = { plain: 0, bin: 1, stiffened: 2, silo: 3, ribs: 4 } as const;

export interface RoundTriangles {
  /** Three corners a triangle: x, y, z after each other, in the building's frame or the world's. */
  readonly pos: number[];
  readonly normal: number[];
  /** Height (m), way round (m; on a roof, turns of its ribs) and SKIN. */
  readonly skin: number[];
  readonly color: number[];
}

/** Their mesh's name. */
export const ROUND_MESH = "typed-round";
/** Corners one can need at most. */
export const ROUND_CORNERS = 900;
/** The pad's edge past the wall and its top (m), and a heap left on it: how far out (of the radius) and how high (of that; both estimates: loose grain rests at about 25°, silage steeper but slumped). */
const PAD = { edge: 0.35, top: 0.05 } as const;
const HEAP = { out: 1.25, high: 0.16 } as const;
const color = new THREE.Color();

type Turn = (v: Vec3) => Vec3;

/** What stands of it, in the world; `body`: a loose bin's, about its middle. */
export function roundTriangles(b: BlockBuilding, damageColors: boolean, body: { at: Turn; turn: Turn } | null): RoundTriangles {
  const out: RoundTriangles = { pos: [], normal: [], skin: [], color: [] };
  const dod = equivalentHouseDod(b.di, b.dod);
  const tint = damageColors && dod > 0 ? DOD_COLORS[dod]! : null;
  const R = b.width / 2;
  const bin = isBin(b);
  const stand: { at: Turn; turn: Turn } = {
    at: (p) => blockToWorld(b, p.x, p.y, p.z),
    turn: (n) => ({ x: n.x * Math.cos(b.yaw) + n.z * Math.sin(b.yaw), y: n.y, z: n.z * Math.cos(b.yaw) - n.x * Math.sin(b.yaw) }),
  };
  const corner = (how: { at: Turn; turn: Turn }, p: Vec3, n: Vec3, skin: readonly [number, number, number]) => {
    const [w, m] = [how.at(p), how.turn(n)];
    out.pos.push(w.x, w.y, w.z);
    out.normal.push(m.x, m.y, m.z);
    out.skin.push(...skin);
    out.color.push(color.r, color.g, color.b);
  };
  /** A flat face as a fan; `paint`: a corner's own normal and what is painted there. */
  const fan = (how: { at: Turn; turn: Turn }, pts: readonly Vec3[], hex: number, paint: (p: Vec3) => { n: Vec3; skin: readonly [number, number, number] }) => {
    color.setHex(hex);
    for (let i = 1; i + 1 < pts.length; i++) for (const p of [pts[0]!, pts[i]!, pts[i + 1]!]) { const { n, skin } = paint(p); corner(how, p, n, skin); }
  };
  const ring = (r: number, y: number): Vec3[] => Array.from({ length: 16 }, (_, k) => ({ x: r * Math.cos(sideAngle(-k - 0.5)), y, z: r * Math.sin(sideAngle(-k - 0.5)) }));
  const flat = (r: number, y: number, hex: number) => fan(stand, ring(r, y), hex, () => ({ n: { x: 0, y: 1, z: 0 }, skin: [0, 0, SKIN.plain] }));

  const planes = roundPlanes(b);
  const dent = b.dent >= 0 ? planes.length - 1 : -1;
  const skinOf = bin ? (b.type === "commercialBin" ? SKIN.stiffened : SKIN.bin) : SKIN.silo;
  const draw = (how: { at: Turn; turn: Turn }, faces: readonly RoundFace[], folded: boolean) => {
    // (Painted by where a corner was on the standing one, so that its rings go with it.)
    const own = folded || how !== stand ? facesOf(planes) : faces;
    faces.forEach(({ plane, pts }, f) => {
      const { n } = planes[plane]!;
      if (n.y < -0.9 || n.y > 0.999) return; // its foot, or its open top
      const roof = plane >= ROUND_ROOF && plane !== dent;
      const where = own[f]!.pts;
      color.setHex(tint ?? (roof ? blockRoofColor(b) : blockWallColor(b)));
      const mid = plane === dent ? sideAngle(b.dent) : roof ? sideAngle((plane - ROUND_ROOF) % 16) : sideAngle(plane < 4 ? plane : plane - 1);
      const near = (a: number) => mid + Math.atan2(Math.sin(a - mid), Math.cos(a - mid));
      // Along the wall from the middle of its front (local −Z), where its door or chute is.
      const front = Math.atan2(Math.sin(mid + Math.PI / 2), Math.cos(mid + Math.PI / 2));
      const flatN = folded ? faceNormal(pts) : n;
      for (let i = 1; i + 1 < pts.length; i++)
        for (const k of [0, i, i + 1]) {
          const p = where[k]!;
          const r = Math.hypot(p.x, p.z);
          const a = r > 1e-3 ? near(Math.atan2(p.z, p.x)) : mid;
          // Round to the eye, but for the side that caved in and one folded up.
          const level = Math.hypot(n.x, n.z);
          const m = folded || plane === dent ? flatN : { x: Math.cos(a) * level, y: n.y, z: Math.sin(a) * level };
          corner(how, pts[k]!, m, [p.y, roof ? (a * 16) / Math.PI : (a - mid + front) * R, roof ? SKIN.ribs : skinOf]);
        }
    });
  };

  if (bin) flat(R + PAD.edge, PAD.top, 0xa7a49c);
  const inside = bin ? FARMS.colors.corn : FARMS.colors.silage;
  const left = (b.fill ?? 0) > 0 && (b.rolledAt >= 0 || b.lost.foot > 0);
  if (left) {
    color.setHex(inside);
    const foot = ring(HEAP.out * R, PAD.top);
    const top = { x: 0, y: HEAP.high * R, z: 0 };
    foot.forEach((p, k) => { for (const v of [p, foot[(k + 1) % 16]!, top]) corner(stand, v, { x: (p.x * 0.2) / R, y: 0.97, z: (p.z * 0.2) / R }, [0, 0, SKIN.plain]); });
  }
  if (b.rolledAt >= 0) {
    if (body) draw(body, bodyFaces(b), b.lost.wreck > 0);
    return out;
  }
  if (b.lost.foot) return out;
  if (!roofOn(b) && heapTop(b) > 0) flat(R * 0.98, heapTop(b) - (bin ? 0 : 0.02), inside);
  draw(stand, facesOf(planes), false);
  return out;
}

function faceNormal(pts: readonly Vec3[]): Vec3 {
  const [a, b, c] = [pts[0]!, pts[1]!, pts[2]!];
  const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const v = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
  const n = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
  const m = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / m, y: n.y / m, z: n.z / m };
}

/** Rings of sheet 1.12 m high with their corrugation, a door and stiffeners; staves with their hoops and a chute; a cone's ribs. Lines thinner than a pixel fade to their average. */
const PAINT = /* glsl */ `
float lineAt(float x, float every, float half_) {
  float d = abs(x - every * floor(x / every + 0.5));
  float w = max(fwidth(x), 1e-5);
  return clamp((half_ + 0.5 * w - d) / w, 0.0, 1.0) * min(1.0, 2.0 * half_ / w);
}
float roundPaint(vec3 s) {
  float kind = floor(s.z + 0.5);
  if (kind < 0.5) return 1.0;
  if (kind > 3.5) return 1.0 - 0.28 * lineAt(s.y, 1.0, 0.05);
  float k = 1.0;
  if (kind > 2.5) {
    // Hoops closer together toward the foot, staves' joints, and the chute.
    k -= 0.4 * lineAt(s.x, 0.38, 0.012);
    k -= 0.10 * lineAt(s.y, 0.254, 0.008);
    if (abs(s.y) < 0.42) k = 0.62 - 0.12 * lineAt(s.x, 0.76, 0.03);
    return k;
  }
  float w = fwidth(s.x);
  k += 0.10 * cos(92.9 * s.x) * (1.0 - smoothstep(0.012, 0.034, w));
  k -= 0.30 * lineAt(s.x, 1.12, 0.018);
  k -= 0.16 * lineAt(s.y + 1.42 * mod(floor(s.x / 1.12), 2.0), 2.84, 0.015);
  if (kind > 1.5) k -= 0.30 * lineAt(s.y, 1.52, 0.045);
  // Its door, in a frame.
  vec2 d = abs(vec2(s.y, s.x - 1.35)) - vec2(0.45, 0.8);
  if (max(d.x, d.y) < 0.0) k = max(d.x, d.y) > -0.07 ? 0.7 : 0.9;
  return k;
}`;

export function roundMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aSkin;\nvarying vec3 vSkin;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSkin = aSkin;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vSkin;\n${PAINT}`).replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= roundPaint(vSkin);");
  };
  m.customProgramCacheKey = () => "round";
  return m;
}

/** The round buildings of a layer in one mesh. */
export class RoundMesh {
  mesh: THREE.Mesh | null = null;
  private slot = new Map<number, number>();
  private readonly changed = new ChangedSlots();
  constructor(private readonly material: THREE.Material) {}

  reset(blocks: readonly BlockBuilding[], group: THREE.Group): void {
    if (this.mesh) {
      group.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = null;
    this.slot.clear();
    blocks.forEach((b, i) => void (isRound(b) && this.slot.set(i, this.slot.size)));
    if (!this.slot.size) return;
    const g = new THREE.BufferGeometry();
    for (const name of ["position", "normal", "aSkin", "color"]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(this.slot.size * ROUND_CORNERS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = ROUND_MESH;
    // (A loose one goes anywhere.)
    this.mesh.frustumCulled = false;
    group.add(this.mesh);
  }

  write(i: number, t: RoundTriangles): void {
    const at = this.slot.get(i);
    if (at === undefined || !this.mesh) return;
    const first = at * ROUND_CORNERS * 3;
    const a = this.mesh.geometry.attributes;
    for (const [name, list] of [["position", t.pos], ["normal", t.normal], ["aSkin", t.skin], ["color", t.color]] as const) {
      const array = (a[name] as THREE.BufferAttribute).array as Float32Array;
      array.fill(0, first, first + ROUND_CORNERS * 3);
      array.set(list, first);
    }
    this.changed.add(at * ROUND_CORNERS, ROUND_CORNERS);
  }

  done(): void {
    if (!this.mesh) return;
    const a = this.mesh.geometry.attributes;
    this.changed.mark(a.position as THREE.BufferAttribute, a.normal as THREE.BufferAttribute, a.aSkin as THREE.BufferAttribute, a.color as THREE.BufferAttribute);
  }
}
