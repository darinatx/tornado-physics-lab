/**
 * The ground (Spec 17, Spec 06): farmland, lawn and pavement blended by a cover mask in one
 * ground material, and the roughness layer tinted into the same material. One surface, so
 * nothing lying on the ground can fight it for depth.
 */
import * as THREE from "three";
import { CITY_VIEW, RENDER } from "../config/render";
import { TERRAIN } from "../config/terrain";
import type { CoverKind } from "../config/terrain";
import { isRoads } from "../core/terrain/paving";
import { groundAt, isField } from "../core/terrain/roughness";
import type { GroundCover, Terrain } from "../core/terrain/roughness";
import type { TornadoState } from "../core/wind/types";
import { fetchDirection } from "../core/wind/windField";
import { createRng } from "../sim/rng";
import { CITY } from "../sim/city";
import { PERIOD } from "./cityTiles";
import { TrackLayer } from "./groundTrackLayer";
import { RoadLayer } from "./roads";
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
  setTrack(track: GroundTrack | null): void;
  /** Show the peak-wind layer over the track (Spec 19 v1.3). */
  setPeakWind(on: boolean): void;
  /** Go on beyond the town as the look-only city's ground (REND-50; null: open country as ever). `side`: what stands there, seen from the side. */
  setCity(side: { color: THREE.Color; cover: number } | null): void;
  /** Draw the city's ground from above into its map, if that is still to do. */
  bake(renderer: THREE.WebGLRenderer): void;
  /** After a lost graphics context. */
  restored(): void;
}

const MASK = 2048;
/** For the look-only city: where in the part of the town that it repeats a place is (0 to 1), and back (m). */
const IN_PERIOD = `(wxz - vec2(${PERIOD.x0.toFixed(1)}, ${PERIOD.z0.toFixed(1)})) / vec2(${PERIOD.x.toFixed(1)}, ${PERIOD.z.toFixed(1)})`;
const OF_PERIOD = `vec2(${PERIOD.x.toFixed(1)}, ${PERIOD.z.toFixed(1)}) + vec2(${PERIOD.x0.toFixed(1)}, ${PERIOD.z0.toFixed(1)})`;

/** The ground's looks: the town's with the country round it, the look-only city's round the town, and that from above for its map. */
type Look = "town" | "city" | "map";
/** Where each has its cover from. */
const COVER_AT: Record<Look, string> = {
  town: `  // (Beyond the town is the city's own ground.)
  vec2 inPeriod = ${IN_PERIOD};
  if (cityOn > 0.5 && inPeriod != clamp(inPeriod, 0.0, 1.0)) discard;
  vec4 m = cityOn > 0.5 ? textureLod(cityMask, inPeriod, 0.0) : texture2D(coverMask, vGroundUv);`,
  city: `  // The town's ground again and again; from afar as its map has it.
  vec2 cityUv = ${IN_PERIOD};
  vec3 fromAbove = texture2D(cityMap, cityUv).rgb;
  float mapped = smoothstep(${CITY_VIEW.mapFrom[0].toFixed(1)}, ${CITY_VIEW.mapFrom[1].toFixed(1)}, max(wpx.x, wpx.y));
  float cityAway = length(wxz - cameraPosition.xz);
  wxz = fract(cityUv) * ${OF_PERIOD};
  vec4 m = textureLod(cityMask, cityUv, 0.0);`,
  map: `  vec4 m = textureLod(cityMask, ${IN_PERIOD}, 0.0);`,
};
/** What comes over it all in the end. */
const LAST: Record<Look, string> = {
  town: "  diffuseColor.rgb = trackTint(diffuseColor.rgb, wxz, m.r, max(slab, street.a));",
  city: `  }
  diffuseColor.rgb = mix(diffuseColor.rgb, fromAbove, mapped);
  // Beyond the last shapes: what stands there hides the more of the ground the flatter one looks at it.
  float hidden = 1.0 - exp(-citySide.w * cityAway / max(cameraPosition.y, 1.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, citySide.rgb, hidden * smoothstep(${(CITY_VIEW.blend * CITY_VIEW.reach).toFixed(1)}, ${CITY_VIEW.reach.toFixed(1)}, cityAway));`,
  map: `  gl_FragColor = vec4(diffuseColor.rgb, 1.0);
  return;`,
};

export function createGround(scene: THREE.Scene, send?: SendRows): Ground {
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
    /** The look-only city: on; its cover and its ground from above, one period of each; what stands there. */
    cityOn: { value: 0 },
    cityMask: { value: null as THREE.Texture | null },
    cityMap: { value: null as THREE.Texture | null },
    citySide: { value: new THREE.Vector4() },
  };
  const trackLayer = new TrackLayer(send);
  const streets = new StreetLayer();
  const roads = new RoadLayer();
  Object.assign(uniforms, trackLayer.uniforms, streets.uniforms, roads.uniforms);
  const look = (part: Look) => {
  const material = new THREE.MeshLambertMaterial({ map: farm, color: 0xb4b8ae });
  material.customProgramCacheKey = () => `ground-${part}`;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGroundUv;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvGroundUv = uv;");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vGroundUv;
uniform sampler2D lawnMap;
uniform sampler2D paveMap;
uniform sampler2D coverMask;
uniform sampler2D roughMap;
uniform float roughOn;
uniform vec4 roughRect;
uniform float groundSize;
uniform float cityOn;
uniform sampler2D cityMask;
uniform sampler2D cityMap;
uniform vec4 citySide;
uniform mat3 lawnXf;
uniform mat3 paveXf;
${TrackLayer.glslHead}
${StreetLayer.glslHead}
${RoadLayer.glslHead}`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  vec2 wxz = vec2(vGroundUv.x - 0.5, 0.5 - vGroundUv.y) * groundSize;
  vec2 wpx = max(fwidth(wxz), vec2(1e-4));
${COVER_AT[part]}  vec4 lawnC = texture2D(lawnMap, (lawnXf * vec3(vGroundUv, 1.0)).xy);
  vec4 paveC = texture2D(paveMap, (paveXf * vec3(vGroundUv, 1.0)).xy);
  // (The lawn's lots are the grid's; where roads run any way, its mean shade, watered here more than there.)
  if (roadOn > 0.5) lawnC.rgb = textureLod(lawnMap, vec2(0.5), 9.0).rgb * (0.93 + 0.14 * streetNoise(wxz / 11.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, lawnC.rgb * 1.25, m.r);
${part === "city" ? "  if (mapped < 1.0) {" : ""}  vec4 street = vec4(0.0);
  vec4 paint = vec4(0.0);
  float slab = m.g;
  float lot = 0.0;
  if (streetOn > 0.5) {
    vec2 ground = pavedLot(wxz, wpx);
    lot = ground.x;
    street = streetSurface(wxz, wpx, ground.y);
    if (lot > 0.0) paint = stallPaint(wxz, wpx);
    slab = max(slab, lot);
  } else if (roadOn > 0.5) street = roadSurface(wxz, wpx);
  diffuseColor.rgb = mix(diffuseColor.rgb, paveC.rgb * mix(1.1, ${(1.1 * LOT_SHADE).toFixed(3)}, lot), slab);
  diffuseColor.rgb = mix(diffuseColor.rgb, paint.rgb, paint.a);
  diffuseColor.rgb = mix(diffuseColor.rgb, street.rgb, street.a);
${LAST[part]}
  if (roughOn > 0.5) {
    vec2 ru = (wxz - roughRect.xy) / roughRect.zw;
    vec4 rc = texture2D(roughMap, clamp(ru, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, rc.rgb, ${ROUGHNESS_SCALE.opacity.toFixed(2)});
  }
}`,
      );
    lawn.updateMatrix();
    pave.updateMatrix();
    sh.uniforms.lawnXf = { value: lawn.matrix };
    sh.uniforms.paveXf = { value: pave.matrix };
  };
  return material;
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), look("town"));
  scene.add(mesh);
  /** The look-only city's ground, made when it is first wanted. */
  let city: { mesh: THREE.Mesh; map: THREE.WebGLRenderTarget; baked: boolean } | null = null;
  function makeCity(): NonNullable<typeof city> {
    // All round the town, with the town's own numbers going on (as the storm's ground does past the sim's).
    const out = CITY_VIEW.ground;
    // (In the shape's plane y goes up as z goes down.)
    const [x0, x1, y0, y1] = [PERIOD.x0, PERIOD.x0 + PERIOD.x, -PERIOD.z0 - PERIOD.z, -PERIOD.z0];
    const shape = new THREE.Shape([[-out, -out], [out, -out], [out, out], [-out, out]].map(([x, y]) => new THREE.Vector2(x, y)));
    shape.holes.push(new THREE.Path([[x0, y0], [x0, y1], [x1, y1], [x1, y0]].map(([x, y]) => new THREE.Vector2(x, y))));
    const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position!;
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(Array.from({ length: pos.count }, (_, i) => [pos.getX(i) / size + 0.5, 0.5 - pos.getZ(i) / size]).flat(), 2));
    const round = new THREE.Mesh(geo, look("city"));
    round.userData.city = true;
    round.frustumCulled = false;
    const map = new THREE.WebGLRenderTarget(CITY_VIEW.map, CITY_VIEW.map, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8, colorSpace: THREE.SRGBColorSpace });
    uniforms.cityMap.value = map.texture;
    scene.add(round);
    return (city = { mesh: round, map, baked: false });
  }
  /** One period of the cover, without the country at its edge. */
  function cityCover(base: GroundCover): void {
    const n = CITY_VIEW.map;
    const data = new Uint8Array(4 * n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const paved = groundAt(base, PERIOD.x0 + ((i + 0.5) / n) * PERIOD.x, PERIOD.z0 + ((j + 0.5) / n) * PERIOD.z) === "pavement";
        data.set(paved ? [0, 255, 0, 255] : [255, 0, 0, 255], 4 * (i + j * n));
      }
    uniforms.cityMask.value?.dispose();
    const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    uniforms.cityMask.value = t;
    if (city) city.baked = false;
  }

  let cover: GroundCover | null | undefined;
  let roughKey = "";
  let roughT = -Infinity;
  return {
    mesh,
    setCity(side) {
      uniforms.cityOn.value = side ? 1 : 0;
      if (side) {
        if (!uniforms.cityMask.value && cover) cityCover(splitCover(cover).rest);
        // (Its color is what the shader multiplies by the light, as the ground's own.)
        uniforms.citySide.value.set(side.color.r, side.color.g, side.color.b, side.cover);
        (city ?? makeCity()).mesh.visible = true;
      } else if (city) city.mesh.visible = false;
      scene.userData.city = !!side;
    },
    bake(renderer) {
      if (!city || city.baked || !uniforms.cityOn.value || !uniforms.cityMask.value) return;
      city.baked = true;
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), look("map"));
      const uv = plane.geometry.attributes.uv!;
      // (Its v goes up with z, as the lookup's does.)
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (PERIOD.x0 + uv.getX(i) * PERIOD.x) / size + 0.5, 0.5 - (PERIOD.z0 + uv.getY(i) * PERIOD.z) / size);
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
      const to = renderer.getRenderTarget();
      renderer.setRenderTarget(city.map);
      const one = new THREE.Scene();
      one.add(plane);
      renderer.render(one, cam);
      renderer.setRenderTarget(to);
      plane.geometry.dispose();
      (plane.material as THREE.Material).dispose();
    },
    setTrack(track) {
      trackLayer.sync(track);
    },
    setPeakWind(on) {
      trackLayer.setPeakWind(on);
    },
    restored() {
      if (city) city.baked = false;
      trackLayer.restored();
    },
    setCover(c) {
      if (c === cover) return;
      cover = c;
      const split = c && splitCover(c);
      const paving = c?.paving ?? null;
      const net = paving && isRoads(paving) ? paving : null;
      streets.set(paving && !isRoads(paving) ? paving : null, split ? split.lots : []);
      roads.set(net);
      const base = split && split.rest;
      uniforms.cityMask.value?.dispose();
      uniforms.cityMask.value = null;
      if (uniforms.cityOn.value && base) cityCover(base);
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
