/**
 * The ground (Spec 17, Spec 06): farmland, lawn and pavement blended by a cover mask in one
 * ground material, and the roughness layer tinted into the same material. One surface, so
 * nothing lying on the ground can fight it for depth.
 */
import * as THREE from "three";
import { RENDER, TOWN_VIEW, TRACK_DRAW } from "../config/render";
import { TERRAIN } from "../config/terrain";
import { TILE } from "../config/towns";
import type { CoverKind } from "../config/terrain";
import { isRoadMap, isRoads } from "../core/terrain/paving";
import { groundAt, isField } from "../core/terrain/roughness";
import type { GroundCover, Terrain } from "../core/terrain/roughness";
import type { TornadoState } from "../core/wind/types";
import { fetchDirection } from "../core/wind/windField";
import { createRng } from "../sim/rng";
import { CITY } from "../sim/city";
import { TrackLayer } from "./groundTrackLayer";
import { GroundColors, MEAN_FIELD, MEAN_YARD, NEAR as NEAR_TILES } from "./groundLook";
import { HALF_FAR } from "./handLand";
import { RoadLayer } from "./roads";
import type { TownHead } from "./tilePack";
import { TownRoads } from "./townRoads";
import type { SendRows } from "./uploads";
import { LOT_SHADE, splitCover, StreetLayer } from "./streets";
import type { GroundTrack } from "../sim/groundTrack";

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
};

function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Open country: field patchwork with crop rows, ~1 km tile, no roads (Spec 17). */
export function farmlandTexture(seed: number): THREE.CanvasTexture {
  const rng = createRng(seed);
  const size = 1024;
  const { c, g } = canvas(size, size);
  const palette = ["#4f5d36", "#5b6a3c", "#6b6a40", "#58663a", "#7a6f48", "#4a5733", "#66734a", "#73694a"];
  const n = 8;
  const cell = size / n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      g.fillStyle = palette[Math.floor(rng() * palette.length)]!;
      g.fillRect(i * cell, j * cell, cell + 1, cell + 1);
      g.globalAlpha = 0.08;
      g.strokeStyle = rng() > 0.5 ? "#000" : "#fff";
      const vertical = rng() > 0.5;
      for (let r = 0; r < cell; r += 6) {
        g.beginPath();
        if (vertical) {
          g.moveTo(i * cell + r, j * cell);
          g.lineTo(i * cell + r, (j + 1) * cell);
        } else {
          g.moveTo(i * cell, j * cell + r);
          g.lineTo((i + 1) * cell, j * cell + r);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
    }
  }
  return texture(c);
}

/**
 * Neighborhood lawn: one block's worth of lots (200 m × 110 m, Spec 05), each mowed in its own
 * shade with faint stripes; the strips between blocks are the same grass (streets, where a town has
 * them, are drawn over it: streets.ts).
 */
export function lawnTexture(seed: number): THREE.CanvasTexture {
  const rng = createRng(seed);
  const W = 1024;
  const H = Math.round((W * CITY.blockZ) / CITY.blockX);
  const { c, g } = canvas(W, H);
  const px = W / CITY.blockX; // pixels per metre
  // The strips between blocks are grass like the yards: same base shade.
  g.fillStyle = "hsl(94, 38%, 29%)";
  g.fillRect(0, 0, W, H);
  const lotW = 23 * px;
  const rowH = (H - 15 * px) / 2;
  for (let row = 0; row < 2; row++) {
    for (let k = 0; k < 8; k++) {
      const x = 7.5 * px + k * lotW;
      const y = 7.5 * px + row * rowH;
      // Each yard a slightly different shade (watering, grass type), low contrast.
      const l = 0.94 + rng() * 0.12;
      const h = 90 + rng() * 8;
      g.fillStyle = `hsl(${h}, ${35 + rng() * 6}%, ${29 * l}%)`;
      g.fillRect(x, y, lotW + 1, rowH + 1);
      // Mowing stripes, ~0.8 m wide, along or across the lot.
      g.globalAlpha = 0.06;
      const across = rng() > 0.5;
      const stripe = 0.8 * px;
      for (let s = 0, n = 0; s < (across ? rowH : lotW); s += stripe, n++) {
        g.fillStyle = n % 2 ? "#ffffff" : "#000000";
        if (across) g.fillRect(x, y + s, lotW, stripe);
        else g.fillRect(x + s, y, stripe, rowH);
      }
      g.globalAlpha = 1;
    }
  }
  // Fine grass speckle.
  g.globalAlpha = 0.05;
  for (let i = 0; i < 40000; i++) {
    g.fillStyle = rng() > 0.5 ? "#2c3d1a" : "#9fbf6a";
    g.fillRect(rng() * W, rng() * H, 1, 1);
  }
  g.globalAlpha = 1;
  return texture(c);
}

/** Urban pavement: light concrete in 5 m slabs with joints, each a slightly different shade; 40 m tile. */
export function pavementTexture(seed: number): THREE.CanvasTexture {
  const rng = createRng(seed);
  const size = 1024;
  const { c, g } = canvas(size, size);
  const px = size / 40;
  g.fillStyle = "#a9a7a1";
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const v = 166 + Math.floor(rng() * 11);
      g.fillStyle = `rgb(${v}, ${v - 2}, ${v - 6})`;
      g.fillRect(i * 5 * px, j * 5 * px, 5 * px, 5 * px);
    }
  }
  g.globalAlpha = 0.5;
  g.strokeStyle = "#6f6c66";
  g.lineWidth = 2;
  for (let k = 0; k <= 8; k++) {
    g.beginPath();
    g.moveTo(k * 5 * px, 0);
    g.lineTo(k * 5 * px, size);
    g.moveTo(0, k * 5 * px);
    g.lineTo(size, k * 5 * px);
    g.stroke();
  }
  g.globalAlpha = 1;
  return texture(c);
}

/** The roughness layer's colour scale (Spec 17): viridis over log10 z₀ from 0.001 to 3 m. */
export const ROUGHNESS_SCALE = {
  min: -3,
  max: Math.log10(3),
  stops: ["#440154", "#46327e", "#365c8d", "#277f8e", "#1fa187", "#4ac16d", "#a0da39", "#fde725"],
  opacity: 0.45,
} as const;

const STOP_RGB = ROUGHNESS_SCALE.stops.map((h) => new THREE.Color(h));
/** Colour for a roughness length (m) on the layer's scale (linear sRGB components 0–1). */
export function roughnessColor(z0: number, out = new THREE.Color()): THREE.Color {
  const u = Math.min(Math.max((Math.log10(z0) - ROUGHNESS_SCALE.min) / (ROUGHNESS_SCALE.max - ROUGHNESS_SCALE.min), 0), 1);
  const s = u * (STOP_RGB.length - 1);
  const k = Math.min(Math.floor(s), STOP_RGB.length - 2);
  return out.copy(STOP_RGB[k]!).lerp(STOP_RGB[k + 1]!, s - k);
}

/**
 * The roughness layer's texels (Spec 17, TERR-14): one per grid node, coloured by the upwind-
 * weighted z₀ for the wind direction over that node now; `rect` places texel centres on the
 * nodes (world x, z of the texture's corner, and its size). Pure: reads the field only.
 */
export function roughnessLayer(terrain: Terrain, s: TornadoState): { data: Uint8Array; nx: number; nz: number; z0: Float32Array; rect: { x0: number; z0: number; w: number; h: number } } {
  const f = isField(terrain) ? terrain : null;
  const nx = f ? f.nx : 1;
  const nz = f ? f.nz : 1;
  const data = new Uint8Array(nx * nz * 4);
  const z0s = new Float32Array(nx * nz);
  const lut = colorLut();
  const n = f ? f.eff.length : 1;
  const sector = TWO_PI_INV * n;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const q = i + j * nx;
      let ln: number;
      if (f) {
        const x = f.originX + i * f.cell;
        const z = f.originZ + j * f.cell;
        const dir = s.tunnel ? (-s.tunnel.dirDeg * Math.PI) / 180 : fetchDirection({ x, y: 0, z }, s);
        // Texels sit on the nodes: read the direction fields there, between the two sectors.
        let u = dir * sector;
        u -= Math.floor(u / n) * n;
        const k0 = Math.floor(u) % n;
        const t = u - Math.floor(u);
        const a0 = f.eff[k0]![q]!;
        ln = a0 + t * (f.eff[(k0 + 1) % n]![q]! - a0);
      } else ln = Math.log(TERRAIN.classZ0[terrain as "open" | "suburban" | "urban"]);
      z0s[q] = Math.exp(ln);
      const li = Math.min(LUT_N - 1, Math.max(0, Math.round(((ln * Math.LOG10E - ROUGHNESS_SCALE.min) / (ROUGHNESS_SCALE.max - ROUGHNESS_SCALE.min)) * (LUT_N - 1))));
      data[q * 4] = lut[li * 3]!;
      data[q * 4 + 1] = lut[li * 3 + 1]!;
      data[q * 4 + 2] = lut[li * 3 + 2]!;
      data[q * 4 + 3] = 255;
    }
  }
  const size = RENDER.groundSize;
  const rect = f ? { x0: f.originX - f.cell / 2, z0: f.originZ - f.cell / 2, w: nx * f.cell, h: nz * f.cell } : { x0: -size / 2, z0: -size / 2, w: size, h: size };
  return { data, nx, nz, z0: z0s, rect };
}

const TWO_PI_INV = 1 / (2 * Math.PI);
const LUT_N = 512;
let lutCache: Uint8Array | null = null;
/** sRGB bytes of the scale at LUT_N steps over its log10 z₀ range (the texture is tagged sRGB). */
function colorLut(): Uint8Array {
  if (lutCache) return lutCache;
  const out = new Uint8Array(LUT_N * 3);
  const col = new THREE.Color();
  for (let k = 0; k < LUT_N; k++) {
    const l = ROUGHNESS_SCALE.min + (k / (LUT_N - 1)) * (ROUGHNESS_SCALE.max - ROUGHNESS_SCALE.min);
    roughnessColor(Math.pow(10, l), col).convertLinearToSRGB();
    out[k * 3] = Math.round(col.r * 255);
    out[k * 3 + 1] = Math.round(col.g * 255);
    out[k * 3 + 2] = Math.round(col.b * 255);
  }
  return (lutCache = out);
}

/** The cover each class draws when the lab overrides the terrain. */
export const CLASS_COVER: Record<"open" | "suburban" | "urban", CoverKind> = { open: "farmland", suburban: "lawn", urban: "pavement" };

export interface Ground {
  readonly mesh: THREE.Mesh;
  /** Redraw the cover mask when the cover changes (by reference). */
  setCover(c: GroundCover | null): void;
  /** Show the roughness layer; refreshed for the field and wind at most every 2 s of sim time. */
  setRoughness(on: boolean, terrain: Terrain, s: TornadoState, time: number): void;
  /** Draw the ground damage tracks (Spec 19); reads the track only. */
  setTrack(track: GroundTrack | null, eye?: { x: number; z: number }): void;
  /** Bytes the page keeps of the ground marks' textures. */
  trackBytes(): number;
  /** Show the peak-wind layer over the track (Spec 19 v1.3). */
  setPeakWind(on: boolean): void;
  /** Draw a generated town's ground, out to the horizon round the camera, in place of the square one (REND-50; null: the square one). */
  setTown(town: { head: TownHead; roads: TownRoads; ground: GroundColors } | null): void;
  /** Draw a hand-made town's land round it, out to the horizon, in place of the patterns; `landOn`: 1 once all of it is there (null: the patterns). */
  setHand(land: { ground: GroundColors; landOn: { value: number } } | null): void;
  /** Before each picture: the ground goes with the camera. */
  follow(x: number, z: number): void;
  /** After a lost graphics context. */
  restored(): void;
}

const MASK = 2048;
/** The ground's looks: the square one's (the labs'), that of the two towns planned by hand, and a generated town's. */
export type Look = "town" | "hand" | "whole";
const vec3 = (c: readonly number[]) => `vec3(${c.map((v) => v.toFixed(5)).join(", ")})`;
/** The hand-made towns' land (handLand.ts), under the pavement, streets and marks they had. (Their streets are the grid's: the lists of roads that run any way are left out, since a
 *  material has room for 16 textures.) */
const HAND_LAND = `
  vec2 wxz = vWhole;
  vec2 wpx = max(fwidth(wxz), vec2(1e-4));
  vec4 m = texture2D(coverMask, vec2(0.5 + wxz.x / groundSize, 0.5 - wxz.y / groundSize));
  float inside = step(max(abs(wxz.x), abs(wxz.y)), ${((NEAR_TILES / 2) * TILE).toFixed(3)});
  // (Its map goes on past its edge, so it is never too far away.)
  diffuseColor.rgb = groundTint(wxz, wxz + ${(HALF_FAR * TILE).toFixed(3)}, vec4(0.0, 0.0, inside * landOn, landOn), min(length(wxz - cameraPosition.xz), 5000.0), mix(${vec3(MEAN_FIELD)}, ${vec3(MEAN_YARD)}, m.r));
  vec4 paveC = texture2D(paveMap, vec2(wxz.x, -wxz.y) / 40.0);`;
/** The square ground's: farmland and lawn as patterns. */
const PATTERNS = `
  vec2 wxz = vec2(vGroundUv.x - 0.5, 0.5 - vGroundUv.y) * groundSize;
  vec2 wpx = max(fwidth(wxz), vec2(1e-4));
  vec4 m = texture2D(coverMask, vGroundUv);
  vec4 lawnC = texture2D(lawnMap, (lawnXf * vec3(vGroundUv, 1.0)).xy);
  vec4 paveC = texture2D(paveMap, (paveXf * vec3(vGroundUv, 1.0)).xy);
  // (The lawn's lots are the grid's; where roads run any way, its mean shade, watered here more than there.)
  if (roadOn > 0.5) lawnC.rgb = textureLod(lawnMap, vec2(0.5), 9.0).rgb * (0.93 + 0.14 * streetNoise(wxz / 11.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, lawnC.rgb * 1.25, m.r);`;
const WHOLE = `{
  vec2 wxz = vWhole;
  vec2 wpx = max(fwidth(wxz), vec2(1e-4));
  float size = max(wpx.x, wpx.y);
  // From afar: built-up land and fields, in squares that blend into each other.
  vec2 cu = (wxz - wholeRect.xy) / wholeRect.z - 0.5;
  vec2 sharp = clamp((fract(cu) - 0.5) * wholeRect.z / max(${TERRAIN.coverBlend.toFixed(1)}, size) + 0.5, 0.0, 1.0);
  vec4 land = textureLod(wholeLand, (floor(cu) + 0.5 + sharp) / wholeRect.w, 0.0);
  float lawn = land.a;
  float away = length(wxz - cameraPosition.xz);
  vec2 rel = wxz - wholeRect.xy;
  vec2 tile = floor(rel / ${TILE.toFixed(4)});
  vec4 has = tile.x < 0.0 || tile.y < 0.0 || tile.x >= tileGrid.z || tile.y >= tileGrid.z ? vec4(0.0) : texelFetch(tileTable, ivec2(3 * int(tile.x) + 2, int(tile.y)), 0);
  // (Its colors are what the light falls on: no material's of their own.)
  diffuseColor.rgb = groundTint(wxz, rel, has, away, land.rgb);
  vec4 street = tileSurface(wxz, mat2(dFdx(wxz), dFdy(wxz)), lawn);
  diffuseColor.rgb = mix(diffuseColor.rgb, street.rgb, street.a);
  diffuseColor.rgb = trackTint(diffuseColor.rgb, wxz, -1.0, street.a);
  // Beyond the last shapes: what stands there hides the more of the ground the flatter one looks at it.
  float hidden = lawn * (1.0 - exp(-wholeSide.w * away / max(cameraPosition.y, 1.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, wholeSide.rgb, hidden * smoothstep(${(TOWN_VIEW.blend * TOWN_VIEW.reach).toFixed(1)}, ${TOWN_VIEW.reach.toFixed(1)}, away));
  if (roughOn > 0.5) {
    vec2 ru = (wxz - roughRect.xy) / roughRect.zw;
    vec4 rc = texture2D(roughMap, clamp(ru, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, rc.rgb, ${ROUGHNESS_SCALE.opacity.toFixed(2)});
  }
}`;

/** The ground's shader in one of its looks, from three's own. */
export function groundFragment(part: Look, fragment: string): string {
  return fragment
    .replace(
      "#include <common>",
      `#include <common>
varying vec2 vGroundUv;
varying vec2 vWhole;
uniform sampler2D lawnMap;
uniform sampler2D paveMap;
uniform sampler2D coverMask;
uniform sampler2D roughMap;
uniform float roughOn;
uniform vec4 roughRect;
uniform float groundSize;
uniform float landOn;
uniform sampler2D wholeLand;
uniform vec4 wholeRect;
uniform vec4 wholeSide;
uniform mat3 lawnXf;
uniform mat3 paveXf;
${TrackLayer.glslHead}
${StreetLayer.glslHead}
${{ town: RoadLayer.glslHead, hand: GroundColors.glslHead, whole: TownRoads.glslHead + GroundColors.glslHead }[part]}`,
    )
    .replace(
      "#include <map_fragment>",
      part === "whole"
        ? WHOLE
        : `${part === "hand" ? "" : "#include <map_fragment>"}
{${part === "hand" ? HAND_LAND : PATTERNS}
  vec4 street = vec4(0.0);
  vec4 paint = vec4(0.0);
  float slab = m.g;
  float lot = 0.0;
  if (streetOn > 0.5) {
    vec2 ground = pavedLot(wxz, wpx);
    lot = ground.x;
    street = streetSurface(wxz, wpx, ground.y);
    if (lot > 0.0) paint = stallPaint(wxz, wpx);
    slab = max(slab, lot);
  }${part === "hand" ? "" : " else if (roadOn > 0.5) street = roadSurface(wxz, mat2(dFdx(wxz), dFdy(wxz)));"}
  diffuseColor.rgb = mix(diffuseColor.rgb, paveC.rgb * mix(1.1, ${(1.1 * LOT_SHADE).toFixed(3)}, lot), slab);
  diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
  diffuseColor.rgb = mix(diffuseColor.rgb, street.rgb, street.a);
  diffuseColor.rgb = trackTint(diffuseColor.rgb, wxz, m.r, max(slab, street.a));
  if (roughOn > 0.5) {
    vec2 ru = (wxz - roughRect.xy) / roughRect.zw;
    vec4 rc = texture2D(roughMap, clamp(ru, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, rc.rgb, ${ROUGHNESS_SCALE.opacity.toFixed(2)});
  }
}`,
    );
}

export function createGround(scene: THREE.Scene, send?: SendRows, mostRows = Infinity): Ground {
  const size = RENDER.groundSize;
  const farm = farmlandTexture(7);
  farm.repeat.set(size / 1000, size / 1000);
  const lawn = lawnTexture(9);
  lawn.repeat.set(size / CITY.blockX, size / CITY.blockZ);
  // Align the lot pattern with the town's blocks (Spec 05: blocks start at −extent/2).
  lawn.offset.set((((size / 2 - CITY.extent / 2) / CITY.blockX) % 1 + 1) % 1, (((size / 2 - CITY.extent / 2) / CITY.blockZ) % 1 + 1) % 1);
  const pave = pavementTexture(13);
  pave.repeat.set(size / 40, size / 40);

  // Cover mask over the whole ground: R = lawn, G = pavement weight.
  const maskData = new Uint8Array(MASK * MASK * 4);
  const mask = new THREE.DataTexture(maskData, MASK, MASK, THREE.RGBAFormat);
  mask.magFilter = THREE.LinearFilter;
  mask.minFilter = THREE.LinearFilter;
  mask.needsUpdate = true;

  // Roughness layer texture (grid nodes); resized to the field.
  let rough = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
  const uniforms = {
    lawnMap: { value: lawn },
    paveMap: { value: pave },
    coverMask: { value: mask },
    roughMap: { value: rough },
    roughOn: { value: 0 },
    roughRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    groundSize: { value: size },
    /** A generated town: its land, that map's first corner (m), the size of its squares (m) and their number to a side; what stands there. */
    wholeLand: { value: null as THREE.Texture | null },
    wholeRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    wholeSide: { value: new THREE.Vector4() },
  };
  const trackLayer = new TrackLayer(send, Math.min(TRACK_DRAW.most, mostRows));
  const streets = new StreetLayer();
  const roads = new RoadLayer();
  Object.assign(uniforms, trackLayer.uniforms, streets.uniforms, roads.uniforms);
  /** `more`: a generated town's roads. */
  const look = (part: Look, more: object = {}) => {
  const material = new THREE.MeshLambertMaterial({ map: farm, color: 0xb4b8ae });
  material.customProgramCacheKey = () => `ground-${part}`;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, more);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGroundUv;\nvarying vec2 vWhole;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvGroundUv = uv;\nvWhole = (modelMatrix * vec4(position, 1.0)).xz;");
    sh.fragmentShader = groundFragment(part, sh.fragmentShader);
    lawn.updateMatrix();
    pave.updateMatrix();
    sh.uniforms.lawnXf = { value: lawn.matrix };
    sh.uniforms.paveXf = { value: pave.matrix };
  };
  return material;
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), look("town"));
  scene.add(mesh);
  /** A town's ground out to the horizon: the near part a square of its own, so that places on it keep their millimeters. */
  let whole: THREE.Mesh | null = null;
  const NEAR = 2 * TOWN_VIEW.reach;
  function wholeShape(): THREE.BufferGeometry {
    const at = [-TOWN_VIEW.ground, -NEAR, NEAR, TOWN_VIEW.ground];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(at.flatMap((z) => at.flatMap((x) => [x, 0, z])), 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(at.flatMap(() => at.flatMap(() => [0, 1, 0])), 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(32), 2));
    geo.setIndex([0, 1, 2, 4, 5, 6, 8, 9, 10].flatMap((k) => [k, k + 4, k + 1, k + 1, k + 4, k + 5]));
    return geo;
  }

  function clearWhole(): void {
    if (whole) {
      scene.remove(whole);
      whole.geometry.dispose();
      (whole.material as THREE.Material).dispose();
      uniforms.wholeLand.value?.dispose();
      uniforms.wholeLand.value = null;
      whole = null;
    }
    mesh.visible = true;
    scene.userData.wideGround = false;
  }
  function showWhole(material: THREE.Material): void {
    whole = new THREE.Mesh(wholeShape(), material);
    whole.userData.wide = true;
    whole.frustumCulled = false;
    scene.add(whole);
    mesh.visible = false;
    // (No storm view's apron round it: this one reaches as far.)
    scene.userData.wideGround = true;
  }

  let cover: GroundCover | null | undefined;
  let roughKey = "";
  let roughT = -Infinity;
  return {
    mesh,
    setTown(town) {
      clearWhole();
      if (!town) return;
      const { head, roads, ground } = town;
      const land = new THREE.DataTexture(head.land.colors, head.land.n, head.land.n, THREE.RGBAFormat);
      land.colorSpace = THREE.SRGBColorSpace;
      // (Beyond the plan the country goes on like this.)
      land.wrapS = land.wrapT = THREE.MirroredRepeatWrapping;
      land.minFilter = land.magFilter = THREE.LinearFilter;
      land.needsUpdate = true;
      uniforms.wholeLand.value = land;
      uniforms.wholeRect.value.set(head.x0, head.z0, head.land.size, head.land.n);
      // (Its color is what the shader multiplies by the light, as the ground's own.)
      uniforms.wholeSide.value.set(head.side.r, head.side.g, head.side.b, head.side.cover);
      showWhole(look("whole", { ...roads.uniforms, ...ground.uniforms }));
    },
    setHand(land) {
      clearWhole();
      if (land) showWhole(look("hand", { ...land.ground.uniforms, landOn: land.landOn }));
    },
    follow(x, z) {
      if (whole) whole.position.set(Math.round(x / 1000) * 1000, 0, Math.round(z / 1000) * 1000);
    },
    setTrack(track, eye) {
      trackLayer.sync(track, eye);
    },
    trackBytes: () => trackLayer.bytes,
    setPeakWind(on) {
      trackLayer.setPeakWind(on);
    },
    restored() {
      trackLayer.restored();
    },
    setCover(c) {
      if (c === cover) return;
      cover = c;
      const split = c && splitCover(c);
      // (A generated town has a ground of its own.)
      if (c?.laid) return;
      const paving = c?.paving && !isRoadMap(c.paving) ? c.paving : null;
      const net = paving && isRoads(paving) ? paving : null;
      streets.set(paving && !isRoads(paving) ? paving : null, split ? split.lots : []);
      roads.set(net);
      const base = split && split.rest;
      const px = size / MASK;
      // Feather each texel over the blend width by supersampling its footprint.
      const k = Math.max(1, Math.round(TERRAIN.coverBlend / px));
      for (let j = 0; j < MASK; j++) {
        // Texture row j is v = (j + 0.5)/MASK; world z = (0.5 − v)·size.
        const z = (0.5 - (j + 0.5) / MASK) * size;
        for (let i = 0; i < MASK; i++) {
          const x = ((i + 0.5) / MASK - 0.5) * size;
          let lw = 0;
          let pv = 0;
          if (base) {
            const kind = groundAt(base, x, z);
            if (k <= 1 || base.rects.length === 0) {
              lw = kind === "lawn" ? 1 : 0;
              pv = kind === "pavement" ? 1 : 0;
            } else {
              // Near a rect edge, average a few samples across the blend width.
              let n = 0;
              for (const dx of [-0.5, 0, 0.5]) {
                for (const dz of [-0.5, 0, 0.5]) {
                  const kk = groundAt(base, x + dx * TERRAIN.coverBlend, z + dz * TERRAIN.coverBlend);
                  lw += kk === "lawn" ? 1 : 0;
                  pv += kk === "pavement" ? 1 : 0;
                  n++;
                }
              }
              lw /= n;
              pv /= n;
            }
          }
          const o = (i + j * MASK) * 4;
          maskData[o] = Math.round(lw * 255);
          maskData[o + 1] = Math.round(pv * 255);
          maskData[o + 2] = 0;
          maskData[o + 3] = 255;
        }
      }
      mask.needsUpdate = true;
    },
    setRoughness(on, terrain, s, time) {
      uniforms.roughOn.value = on ? 1 : 0;
      if (!on) {
        roughKey = "";
        return;
      }
      const key = isField(terrain) ? `f${terrain.version}` : terrain;
      if (key === roughKey && Math.abs(time - roughT) < TERRAIN.updateInterval) return;
      roughKey = key;
      roughT = time;
      const { data, nx, nz, rect } = roughnessLayer(terrain, s);
      if (rough.image.width !== nx || rough.image.height !== nz) {
        rough.dispose();
        rough = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat);
        rough.magFilter = THREE.LinearFilter;
        rough.minFilter = THREE.LinearFilter;
        rough.colorSpace = THREE.SRGBColorSpace;
        uniforms.roughMap.value = rough;
      } else (rough.image.data as Uint8Array).set(data);
      rough.needsUpdate = true;
      uniforms.roughRect.value.set(rect.x0, rect.z0, rect.w, rect.h);
    },
  };
}
