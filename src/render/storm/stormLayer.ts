/**
 * POC (Phase 10): the parent supercell drawn over the MAIN simulator, tracking its tornado.
 * Nothing in src/ is changed. This module catches the sim's WebGLRenderer when it is created
 * (via the outputColorSpace setter, which createRenderer calls) and wraps its render():
 *   1. the sim's own scene (town, debris, ground) renders into a texture with depth;
 *   2. the storm volume is baked and raymarched in a storm frame centred on the sim's tornado,
 *      turned so the storm's motion lines up with the tornado's track;
 *   3. a composite lays the storm over the town and shades the town with the storm's shadow.
 * The storm takes the sim's cloud base, its lifecycle, and its condensation-funnel physics.
 */
import * as THREE from "three";
import { funnelBottom, funnelRadius } from "../../core/wind/condensation";
import { centralDeficit } from "../../core/wind/pressure";
import { startView } from "../cameraFly";
import { outerReach } from "../../core/wind/windField";
import type { SimSnapshot } from "../../sim/types";
import type { Piece } from "../../core/debris/piece";
import type { RenderPass, SimRenderer } from "../renderer";
import { PGRID, precipGrid, PRESETS, RADAR_SITE, STORM_MOTION, stormState, type PresetName, type StormState } from "../../core/storm";
import { bakeDensityFrag, bakeLightFrag, bakeSkyFrag, COMMON, depthKmFrag, FINE, fullscreenVert, GRID, volumeFrag } from "./shaders";
import { makeNoiseTexture } from "./noise3d";
import { createTornadoBaker } from "./torBake";
import { applySkeleton, skeletonUniforms } from "./skeletonUniforms";
import { debrisBeamWeight, drawRadar, type DebrisEcho, type RadarMode } from "./radar";
import { DEBRIS_KINDS } from "../../config/debris";
import { growthSimple, LCS, type Growth, type SimpleGrowth } from "../../core/storm";
import { stormAt } from "../../core/storm/state";
import { StormClock } from "../../sim/stormClock";
import { StormHeading } from "../../sim/stormFrame";
import { createSimpleClouds, debugKinds, type CloudEnv } from "./simpleClouds";

export const stormParams = {
  enabled: true,
  preset: "Classic" as PresetName,
  radar: "Reflectivity" as RadarMode,
  structure: false,
  /** Console switch: draw with the fine grid around the mesocyclone (compare with it off). */
  fine: true,
  volumeScale: 0.35, // clouds are soft and frame-blended: 35% looks like 50% at ~70% of the cost
  /** "sim": the main sim's funnel (swirl aloft, ambient cloud base). "inflow": near-ground swirl
   *  (corner-flow overshoot) and the wall cloud's base, the LCL of the air feeding the tornado. */
  funnel: "inflow" as "sim" | "inflow",
  /** Profiling switches (console only): skip one stage of the storm layer to time it. */
  skip: { precip: false, grids: false, tornado: false, volume: false, hide: false },
  /** Set by the storm layer: a world camera pose south-east of the storm, at the wall cloud. */
  chaserView: null as null | (() => { position: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } }),
  /** Set by the storm layer: storm frame (km east, km up, km north) → world metres (console use). */
  referenceView: null as null | (() => { position: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } }),
  debug: 0, // 1: composite shows the ground without the storm volume; 2: and without its shadow
  /** Whole-storm life cycle (lifecycle.ts): off = the mature storm, driven by the tornado. */
  lifecycle: new StormClock(),
  lifeOverride: null as number | null, // debug: storm life stage 0..1 instead of the tornado's
  debugV: [1, 1, 0, 0], // volume debug: step scale, rain scale, no erosion
  afterRender: null as null | ((r: THREE.WebGLRenderer) => void),
  toWorld: null as null | ((e: number, h: number, n: number) => { x: number; y: number; z: number }),
  /** Simple renderer: parcel and shaft counts, ms of CPU per frame (console). */
  info: null as null | (() => object),
  /** Parcel mode: eighths of the coarse light grid baked per frame (8 = all, every frame). */
  lightEighths: 2,
  /** Parcel mode: rebuild the whole density grid every frame (false: an eighth per frame, as before). */
  densFull: false, // the coarse density: all of it every frame (true), or interleaved halves
};

const compositeFrag = /* glsl */ `
  ${COMMON}
  uniform sampler3D tLight, tLightF;
  uniform sampler2D tScene, tDepth, tVol;
  uniform mat4 uInvProj, uCamWorld, uW2S; // uW2S: world metres → storm frame km
  uniform vec3 uSunW;
  uniform float uLogFar, uExposure, uDbg;
  uniform vec2 uVolSize; // the cloud layer's (low) resolution, pixels
  uniform vec3 uFogCol;      // the sim's fog / sky colour (linear)
  uniform vec2 uFogRange;    // the sim's fog near, far (m)
  varying vec2 vUv;
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec4 vp = uInvProj * vec4(ndc, 1.0, 1.0);
    vec3 vd = normalize(vp.xyz / vp.w);
    vec3 rd = normalize(mat3(uCamWorld) * vd);
    float d = texture(tDepth, vUv).x;
    vec3 bg;
    vec3 fog = uFogCol * uExposure;
    if (d >= 1.0 && rd.y >= 0.0) {
      // sky: the sim's own sky colour at the horizon (so its fogged ground meets it), darker aloft
      float up = max(rd.y, 0.0);
      bg = mix(fog, vec3(0.14, 0.2, 0.32), pow(up, 0.6)); // exactly the fog at the horizon
      float sd = max(dot(rd, uSunW), 0.0);
      bg += vec3(1.0, 0.85, 0.6) * (pow(sd, 600.0) * 40.0 + pow(sd, 8.0) * 0.3);
      // the low sun lighting the country beyond the storm: a warm band under the base toward the sun
      vec2 rh = normalize(rd.xz + 1e-5), sh = normalize(uSunW.xz + 1e-5);
      bg += vec3(1.0, 0.72, 0.45) * 0.15 * pow(max(dot(rh, sh), 0.0), 3.0) * exp(-up * 14.0);
    } else if (d >= 1.0) {
      // past the edge of the sim's ground: carry the ground on, fogged the way the sim fogs it
      float dist = uCamWorld[3].y / max(-rd.y, 1e-4);
      vec3 pw = uCamWorld[3].xyz + rd * dist;
      vec3 ps = (uW2S * vec4(pw, 1.0)).xyz;
      ps.y = 0.01;
      vec3 uvw = toUVW(ps);
      vec2 lt = vec2(1.0);
      if (all(greaterThan(uvw.xy, vec2(0.0))) && all(lessThan(uvw.xy, vec2(1.0)))) lt = texture(tLight, uvw).rg;
      if (uDbg > 1.5) lt = vec2(1.0);
      // the sim's own ground colour (its average, measured through the same tone curve), shaded
      // the way the composite shades the sim's ground, so the two meet without a seam
      vec3 ground = vec3(0.0276, 0.0322, 0.0116) * uExposure * (0.55 + 0.45 * lt.r) * (0.85 + 0.15 * lt.g);
      float ff = clamp((dist * max(-vd.z, 1e-4) - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0); // by view depth, like the sim
      bg = mix(ground, fog, ff);
    } else {
      // the town as the sim drew it, in the storm's shadow
      float w = exp2(d * uLogFar) - 1.0;
      vec3 pw = uCamWorld[3].xyz + rd * (w / max(-vd.z, 1e-4));
      vec3 ps = (uW2S * vec4(pw, 1.0)).xyz;
      ps.y = max(ps.y, 0.01);
      vec3 fu = toUVWFine(ps);
      vec2 lt = vec2(1.0);
      vec3 uvw = toUVW(ps);
      if (uUseFine > 0.5 && inFine(fu)) lt = texture(tLightF, fu).rg;
      else if (all(greaterThan(uvw.xy, vec2(0.0))) && all(lessThan(uvw.xy, vec2(1.0)))) lt = texture(tLight, uvw).rg;
      // the sim already lights the town for an overcast day; the storm only adds its shadow
      // shadow only the part the sim didn't fog (three.js fogs by view depth, linearly), so the
      // sim's ground matches the ground carried on past its edge
      float ffS = clamp((w - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0);
      float shade = (0.55 + 0.45 * lt.r) * (0.85 + 0.15 * lt.g);
      if (uDbg > 1.5) shade = 1.0;
      bg = texture(tScene, vUv).rgb * uExposure * mix(shade, 1.0, ffS);
    }
    // Edge-aware upscaling: the cloud layer is traced at low resolution, each low-res pixel up to
    // whatever its centre's ray hit. Take it only from the neighbouring low-res pixels that saw
    // what this pixel sees (by depth): stretched plainly, a debris piece smaller than a low-res
    // pixel cut a blocky hole in the cloud round itself (stair-stepped halos).
    vec4 vol;
    {
      vec2 f = vUv * uVolSize - 0.5, b = floor(f), fr = f - b;
      float z = d >= 1.0 ? 1e7 : exp2(d * uLogFar) - 1.0;
      vec4 acc = vec4(0.0), best = vec4(0.0);
      float ws = 0.0, bestE = 1e9;
      for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
        vec2 o = vec2(float(i), float(j));
        vec2 u = (b + o + 0.5) / uVolSize;
        float di = texture(tDepth, u).x;
        float zi = di >= 1.0 ? 1e7 : exp2(di * uLogFar) - 1.0;
        float e = abs(zi - z) / max(min(zi, z), 1.0);
        vec2 wb2 = mix(1.0 - fr, fr, o);
        float wgt = wb2.x * wb2.y * exp(-e * 30.0);
        vec4 v = texture(tVol, u);
        acc += v * wgt;
        ws += wgt;
        if (e < bestE) { bestE = e; best = v; }
      }
      vol = ws > 1e-4 ? acc / ws : best;
    }
    if (uDbg > 0.5) vol = vec4(0.0, 0.0, 0.0, 1.0); // debug: ground only
    vec3 col = bg * vol.a + vol.rgb;
    col = aces(col * 0.85);
    gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
  }
`;

type Render = RenderPass;

/** What the storm layer reads from the sim and drives in the view (in place of the POC's
 *  `window.sim` and `window.view`). */
export interface StormHost {
  view: Pick<SimRenderer, "setRenderHook" | "setView">;
  /** The sim's current settings: core radius (m), direction of travel (deg), cloud base (m). */
  params(): { rMax: number; heading: number; cloudBase: number };
  /** The sim's debris pieces (the radar's debris signature). */
  debris(): Iterable<Piece>;
}
let host: StormHost;

/** Draw the storm through the sim renderer's render hook (STORM-13). With the storm off the frame
 *  is the plain render, with the sim's own clouds shown. */
export function installStorm(h: StormHost): void {
  host = h;
  let layer: ReturnType<typeof createLayer> | null = null;
  h.view.setRenderHook(({ renderer, scene, camera, snapshot, render }) => {
    if (!stormParams.enabled) {
      hideSimClouds(scene, false);
      render(scene, camera);
      return;
    }
    layer ??= createLayer(renderer, render);
    layer.render(scene, camera, snapshot);
  });
}

/** The sim's own flat cloud deck, wall-cloud disk, funnel mesh and dust-tracer sprites: replaced by
 *  the volume (its debris cloud draws the lofted dust). The sim resets the funnel's and the
 *  tracers' visibility every frame, so they only need hiding. */
/**
 * Ground apron: the sim's ground is a 12 km square. Past it, the same material (same farm
 * texture, colour and lighting, fogged by three.js the same way) carries on as a ring out to
 * APRON_HALF, drawn only in the storm pass, so there is no seam where the sim's ground ends.
 */
const APRON_HALF = 120_000; // m
const APRON_FAR = 150_000; // m: camera far plane during the storm pass, to reach the apron's edge
let apron: THREE.Mesh | null | undefined;
function groundApron(scene: THREE.Scene): THREE.Mesh | null {
  if (apron !== undefined) return apron;
  let ground: THREE.Mesh | null = null;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (ground || !m.isMesh || !(m.material instanceof THREE.MeshLambertMaterial) || !m.material.map) return;
    const b = new THREE.Box3().setFromObject(m);
    if (b.max.x - b.min.x > 5000 && b.max.y - b.min.y < 1) ground = m;
  });
  if (!ground) return (apron = null);
  const g = ground as THREE.Mesh;
  const box = new THREE.Box3().setFromObject(g);
  const half = (box.max.x - box.min.x) / 2;
  const cx = (box.max.x + box.min.x) / 2, cz = (box.max.z + box.min.z) / 2;
  const shape = new THREE.Shape([new THREE.Vector2(-APRON_HALF, -APRON_HALF), new THREE.Vector2(APRON_HALF, -APRON_HALF), new THREE.Vector2(APRON_HALF, APRON_HALF), new THREE.Vector2(-APRON_HALF, APRON_HALF)]);
  shape.holes.push(new THREE.Path([new THREE.Vector2(-half, -half), new THREE.Vector2(-half, half), new THREE.Vector2(half, half), new THREE.Vector2(half, -half)]));
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2); // shape y → world -z
  // UVs as the sim's plane has them (0..1 over its square; the texture repeats via map.repeat),
  // so the farm tiles continue in phase across the edge
  const pos = geo.attributes.position!;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[2 * i] = (pos.getX(i) + half) / (2 * half);
    uv[2 * i + 1] = (-pos.getZ(i) + half) / (2 * half);
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const src = g.material as THREE.MeshLambertMaterial;
  const mat = new THREE.MeshLambertMaterial({ map: src.map, color: src.color });
  apron = new THREE.Mesh(geo, mat);
  apron.position.set(cx, box.max.y, cz);
  apron.receiveShadow = g.receiveShadow;
  apron.matrixAutoUpdate = false;
  apron.updateMatrix();
  return apron;
}

function hideSimClouds(scene: THREE.Scene, hide: boolean, deckOnly = false): void {
  scene.traverse((o) => {
    if ((o as THREE.Points).isPoints && hide && !deckOnly && ((o as THREE.Points).material as THREE.PointsMaterial).isPointsMaterial) {
      o.visible = false;
      return;
    }
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material & { uniforms?: Record<string, unknown>; map?: unknown; alphaMap?: unknown };
    const deck = m.geometry.type === "PlaneGeometry" && (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial && !!mat.map;
    const wall = m.geometry.type === "CircleGeometry" && !!mat.alphaMap;
    const funnel = !!mat.uniforms && "uSpin" in mat.uniforms && "uDust" in mat.uniforms;
    if (deck || wall) m.visible = !hide;
    if (funnel && hide && !deckOnly) m.visible = false;
  });
}

function createLayer(renderer: THREE.WebGLRenderer, renderOrig: Render) {
  const quad = new THREE.PlaneGeometry(2, 2);
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Precip grid → texture (rain), and the radar.
  const pGrid = new Float32Array(PGRID.n * PGRID.n);
  const pRadar = new Float32Array(PGRID.n * PGRID.n); // the echo the radar sees (pGrid: the visible rain)
  const pSlot = new Float32Array(PGRID.n * PGRID.n); // clear slot (model.ts precipFields)
  const pHalf = new Uint16Array(PGRID.n * PGRID.n * 2); // rain, clear slot
  const precipTex = new THREE.DataTexture(pHalf, PGRID.n, PGRID.n, THREE.RGFormat, THREE.HalfFloatType);
  precipTex.minFilter = precipTex.magFilter = THREE.LinearFilter;

  const make3D = (nx: number, ny: number, nh: number, rgba = false): THREE.WebGL3DRenderTarget => {
    const rt = new THREE.WebGL3DRenderTarget(nx, ny, nh, { depthBuffer: false });
    rt.texture.format = rgba ? THREE.RGBAFormat : THREE.RGFormat;
    rt.texture.type = THREE.HalfFloatType;
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.ClampToEdgeWrapping;
    return rt;
  };
  // cloud, rain, and (parcel mode) how laminar the cloud is (smooth, not billowed)
  const densRT = make3D(GRID.nx, GRID.ny, GRID.nh, true);
  const lightRT = make3D(GRID.nx, GRID.ny, GRID.nh);
  const densFineRT = make3D(FINE.n, FINE.n, FINE.nh, true);
  // parcel mode: the parcels splatted into the coarse and the fine grid's layouts
  const parcelRT = make3D(GRID.nx, GRID.ny, GRID.nh);
  const parcelFineRT = make3D(FINE.n, FINE.n, FINE.nh);
  const lightFineRT = make3D(FINE.n, FINE.n, FINE.nh);
  // parcel mode: skylight at half horizontal resolution, ping-ponged and blended over frames
  // (bakeSkyFrag). Full vertical resolution: at half, the anvil's dark interior bled onto its thin
  // top surface as stains.
  let skyA = make3D(GRID.nx / 2, GRID.ny / 2, GRID.nh);
  let skyB = make3D(GRID.nx / 2, GRID.ny / 2, GRID.nh);
  let skyReset = true;
  let skyStill = 0;

  const sunS = new THREE.Vector3();
  const U = {
    uUseFine: { value: 1 },
    uTime: { value: 0 },
    uSun: { value: sunS },
    uBaseH: { value: 1.3 },
    uRainK: { value: 1 },
    uRainAnvil: { value: 0 },
    uStriation: { value: 0.2 },
    uTowerScale: { value: 1 },
    uWallGrow: { value: 1 },
    uMesoAng: { value: 0 },
    uMesoV: { value: 28 },
    uTorVm: { value: 0 },
    uTorRk: { value: 0.3 },
    uFlank: { value: 1 },
    uParcels: { value: 0 },
    uRfd: { value: 0 },
    tParcel: { value: parcelRT.texture },
    tParcelF: { value: parcelFineRT.texture },
    tSky: { value: skyA.texture },
    ...skeletonUniforms(),
    tNoise: { value: makeNoiseTexture() },
    tPrecip: { value: precipTex },
    tDens: { value: densRT.texture },
    tLight: { value: lightRT.texture },
    tDensF: { value: densFineRT.texture },
    tLightF: { value: lightFineRT.texture },
  };
  const TOR = {
    uTorA: { value: new THREE.Vector4() },
    uTorB: { value: new THREE.Vector4() },
    uTorC: { value: new THREE.Vector4() },
    uSpin: { value: 0.5 },
    uFunMode: { value: 1 },
    uFunR: { value: new Array<number>(24).fill(0) },
    uTorGrid: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  const torBaker = createTornadoBaker(renderer, renderOrig, U, TOR);

  const bakeDensMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeDensityFrag, depthTest: false, depthWrite: false, uniforms: { ...U, uLayerV: { value: 0 }, uFine: { value: 0 } } });
  const bakeLightMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeLightFrag, depthTest: false, depthWrite: false, uniforms: { ...U, uLayerV: { value: 0 }, uFine: { value: 0 } } });
  const bakeSkyMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeSkyFrag, depthTest: false, depthWrite: false, uniforms: { ...U, tSkyPrev: { value: null }, uLayerV: { value: 0 }, uSkySeed: { value: 0 }, uSkyBlend: { value: 1 } } });
  const bakeMesh = new THREE.Mesh(quad, bakeDensMat);
  const bakeScene = new THREE.Scene();
  bakeScene.add(bakeMesh);
  let bakeCursor = 0;
  let densHalf = 0; // which interleaved half of the coarse density layers this frame rebuilds
  let bakeStill = 0; // frames the storm has been unchanged (the bakes then stop)
  let bakeKey = "";
  let fineHalf = 0;
  const bake = (eighths: number): void => {
    const passes = [
      [bakeDensMat, densRT, 0, GRID.nh],
      [bakeDensMat, densFineRT, 1, FINE.nh],
      [bakeLightMat, lightRT, 0, GRID.nh],
      [bakeLightMat, lightFineRT, 1, FINE.nh],
    ] as const;
    // A still storm (paused, nothing changed) gives the same grids every frame: once they have all
    // been rebuilt since the last change (16 frames covers every layer of every pass), stop
    // rebuilding them. Paused, the bakes cost most of the frame for nothing (~26 fps vs ~78).
    const key = `${stormParams.preset}|${stormParams.fine}|${stormParams.debugV.join(",")}|${debugKinds.mask}|${stormParams.densFull}|${stormParams.lightEighths}`;
    bakeStill = clock.stormDt > 0 || skyReset || needWarm || key !== bakeKey || eighths > 1 ? 0 : bakeStill + 1;
    bakeKey = key;
    for (const [mat, rt, fine, nh] of bakeStill > 16 ? [] : passes) {
      bakeMesh.material = mat;
      mat.uniforms.uFine!.value = fine;
      // The fine grid (wall cloud, scud, funnel surroundings) is small and moves fast: all of it
      // every frame, so its fragments move smoothly. The coarse grid: an eighth per frame.
      const per = nh / 8;
      // fine grid: half its layers each frame (all of it every 2 frames); coarse: an eighth
      // coarse: interleaved (layers cursor, cursor+8, ...), so a storm changing faster than the
      // grid refreshes (the life cycle's time-lapse) blurs slightly instead of showing in bands
      // Parcel mode: the parcels move every frame (~0.1 km at x60), so a grid refreshed an eighth
      // at a time held a lump's layers up to 8 frames apart, and its sunlit patches blinked as each
      // layer caught up. The density bake is cheap here (a texture read and noise): all of it every
      // frame, both grids; the light a quarter (coarse) and half (fine) per frame.
      const parcels = true;
      const isDens = mat === bakeDensMat;
      let count = fine ? nh / 2 : eighths * per;
      let start = fine ? ((fineHalf % 2) * nh) / 2 : bakeCursor;
      if (parcels && isDens && !fine) {
        // the whole grid every frame (densFull), or interleaved halves (even layers, then odd): a
        // lump's layers at most one frame apart, at about two thirds of the frame cost (measured
        // 23 -> ~30 fps at minute 48; the full rebuild was ~12 ms of a 43 ms frame)
        count = stormParams.densFull ? nh : nh / 2;
        start = 0;
      } else if (parcels && isDens && stormParams.densFull) {
        count = nh;
        start = 0;
      } else if (parcels && !fine) {
        count = Math.min(nh, stormParams.lightEighths * eighths * per);
      } else if (parcels && fine && stormParams.lightEighths >= 8) {
        count = nh;
        start = 0;
      }
      for (let k = 0; k < count; k++) {
        const layer = parcels && isDens && !fine && !stormParams.densFull
          ? 2 * k + densHalf
          : fine ? (start + k) % nh : (start + (k % per) * 8 + Math.floor(k / per)) % nh;
        mat.uniforms.uLayerV!.value = (layer + 0.5) / nh;
        renderer.setRenderTarget(rt, layer);
        renderOrig(bakeScene, fsCam);
      }
    }
    bakeCursor = (bakeCursor + eighths) % 8;
    fineHalf = 1 - fineHalf;
    densHalf = 1 - densHalf;
    // When the storm isn't moving (paused), stop re-randomising once settled: each new pattern
    // blended in made the sky lighting shimmer, layer by layer, on a still storm.
    skyStill = clock.stormDt > 0 || skyReset ? 0 : skyStill + 1;
    // (paused: a true running mean over 64 frames, each weighted 1/n, so the per-voxel noise
    // averages out; stopped after 24 frames of a 25 % blend it was left as a lattice of dots, one per
    // ~1 km cell, across the sunlit tower and anvil from afar)
    if (true && skyStill < 64) {
      // skylight: the whole half-resolution grid every frame, a new random pattern each time,
      // averaged into the last frames' (15% new): no blotches, and smooth as the storm moves
      bakeMesh.material = bakeSkyMat;
      const su = bakeSkyMat.uniforms;
      su.tSkyPrev!.value = skyA.texture;
      su.uSkySeed!.value = (frame % 97) * 1.37; // a new pattern each frame (deterministic)
      su.uSkyBlend!.value = skyReset ? 1 : skyStill > 0 ? 1 / (skyStill + 3) : 0.15;
      skyReset = false;
      for (let l = 0; l < skyB.depth; l++) {
        su.uLayerV!.value = (l + 0.5) / skyB.depth;
        renderer.setRenderTarget(skyB, l);
        renderOrig(bakeScene, fsCam);
      }
      [skyA, skyB] = [skyB, skyA];
      U.tSky.value = skyA.texture;
    }
  };

  // Screen targets.
  let sceneRT: THREE.WebGLRenderTarget;
  let volRT: THREE.WebGLRenderTarget;
  let volPrev: THREE.WebGLRenderTarget;
  let depRT: THREE.WebGLRenderTarget; // the scene's distance per low-res pixel, this frame and last
  let depPrev: THREE.WebGLRenderTarget;
  let size = new THREE.Vector2(-1, -1);
  let scale = -1;
  const ensureTargets = (): void => {
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (s.equals(size) && scale === stormParams.volumeScale) return;
    size = s;
    scale = stormParams.volumeScale;
    sceneRT?.dispose();
    volRT?.dispose();
    volPrev?.dispose();
    sceneRT = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(s.x, s.y) });
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    const w = Math.ceil(s.x * scale);
    const h = Math.ceil(s.y * scale);
    volRT = new THREE.WebGLRenderTarget(w, h, o);
    volPrev = new THREE.WebGLRenderTarget(w, h, o);
    const od = { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
    depRT?.dispose();
    depPrev?.dispose();
    depRT = new THREE.WebGLRenderTarget(w, h, od);
    depPrev = new THREE.WebGLRenderTarget(w, h, od);
    resetHistory = true;
  };
  let resetHistory = true;

  const volMat = new THREE.ShaderMaterial({
    vertexShader: fullscreenVert,
    fragmentShader: volumeFrag,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      ...U,
      ...TOR,
      tTor: { value: torBaker.density },
      tTorL: { value: torBaker.light },
      tDepth: { value: null },
      uInvProj: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() },
      uFrame: { value: 0 },
      tHist: { value: null },
      uLogFar: { value: 0 },
      uFogVol: { value: new THREE.Color() },
      uFogVolKm: { value: new THREE.Vector2() },
      uPrevViewProj: { value: new THREE.Matrix4() },
      uHistW: { value: 0 },
      tDepPrev: { value: null },
      uDepPrevOn: { value: 0 },
      uDbgV: { value: new THREE.Vector4(1, 1, 0, 0) },
    },
  });
  // (shares the volume pass's camera and depth uniforms)
  const depMat = new THREE.ShaderMaterial({
    vertexShader: fullscreenVert,
    fragmentShader: depthKmFrag,
    depthTest: false,
    depthWrite: false,
    uniforms: { tDepth: volMat.uniforms.tDepth!, uInvProj: volMat.uniforms.uInvProj!, uCamWorld: volMat.uniforms.uCamWorld!, uCamPos: volMat.uniforms.uCamPos!, uLogFar: volMat.uniforms.uLogFar! },
  });
  const depScene = new THREE.Scene();
  depScene.add(new THREE.Mesh(quad, depMat));
  const compMat = new THREE.ShaderMaterial({
    vertexShader: fullscreenVert,
    fragmentShader: compositeFrag,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      ...U,
      tScene: { value: null },
      tDepth: { value: null },
      tVol: { value: null },
      uInvProj: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uW2S: { value: new THREE.Matrix4() },
      uSunW: { value: new THREE.Vector3() },
      uLogFar: { value: 0 },
      uExposure: { value: 1 },
      uFogCol: { value: new THREE.Color() },
      uFogRange: { value: new THREE.Vector2(2500, 12000) },
      uDbg: { value: 0 },
      uVolSize: { value: new THREE.Vector2(1, 1) },
    },
  });
  const volScene = new THREE.Scene();
  volScene.add(new THREE.Mesh(quad, volMat));
  const compScene = new THREE.Scene();
  compScene.add(new THREE.Mesh(quad, compMat));

  // Radar inset.
  let lcUI: (g: Growth) => void = () => {};
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:1000;background:rgba(10,12,16,.85);padding:6px;border-radius:6px;font:11px system-ui;color:#cfd6de";
  const title = document.createElement("div");
  title.style.cssText = "margin-bottom:4px;max-width:230px;font-size:10px;opacity:.8";
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 300;
  // small by default; click it to enlarge (and click again to shrink)
  canvas.style.cssText = "display:block;width:140px;height:140px;cursor:zoom-in";
  canvas.title = "Click to enlarge";
  canvas.onclick = () => {
    const big = canvas.style.width === "140px";
    canvas.style.width = canvas.style.height = big ? "300px" : "140px";
    canvas.style.cursor = big ? "zoom-out" : "zoom-in";
    canvas.title = big ? "Click to shrink" : "Click to enlarge";
  };
  const ctl = document.createElement("div");
  ctl.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:4px;max-width:230px";
  ctl.innerHTML = `<label><input type="checkbox" checked> Storm</label><label><input type="checkbox"> Structure</label>
    <select><option>LP</option><option selected>Classic</option><option>HP</option></select>
    <select><option value="Reflectivity">Reflectivity</option><option value="Velocity">Velocity</option><option value="Storm-relative velocity">SR velocity</option><option value="Correlation coefficient">CC</option></select>
    <select title="Cloud resolution (fraction of screen pixels the clouds are raymarched at)"><option value="0.35" selected>35%</option><option value="0.5">50%</option><option value="0.75">75%</option></select>
    <select title="Funnel physics"><option value="inflow" selected title="near-ground swirl, wall-cloud base">Funnel: inflow</option><option value="sim" title="swirl aloft, ambient base">Funnel: sim</option></select>`;
  const [chk, chkS] = ctl.getElementsByTagName("input");
  chkS!.onchange = () => (stormParams.structure = chkS!.checked);
  const [selP, selR, selQ, selF] = ctl.getElementsByTagName("select");
  selQ!.onchange = () => (stormParams.volumeScale = Number(selQ!.value));
  selF!.onchange = () => (stormParams.funnel = selF!.value as "sim" | "inflow");
  chk!.onchange = () => (stormParams.enabled = chk!.checked);
  selP!.onchange = () => {
    stormParams.preset = selP!.value as PresetName;
    // a different storm: rebuild its clouds now (they stayed the last type's), and its own cloud
    // base (LP storms' bases are high, HP storms' low; the base stayed at 1200 m whatever the type)
    needWarm = true;
    radarAt = -1e9;
    setStormBase(PRESETS[stormParams.preset].baseH * 1000);
  };
  selR!.onchange = () => (stormParams.radar = selR!.value as RadarMode);
  const chase = document.createElement("button");
  chase.textContent = "📷 Chaser";
  chase.title = "Chaser view: wall cloud and tail cloud";
  chase.style.cssText = "font:11px system-ui;cursor:pointer";
  chase.onclick = () => {
    const v = stormParams.chaserView?.();
    const view = host.view;
    if (v && view) view.setView(v.position, v.target);
  };
  const ref = document.createElement("button");
  ref.textContent = "📷 Reference";
  ref.title = "Reference view: 12 km SE of the updraft, looking NW";
  ref.style.cssText = chase.style.cssText;
  ref.onclick = () => {
    const v = stormParams.referenceView?.();
    const view = host.view;
    if (v && view) view.setView(v.position, v.target);
  };
  // Instruments off: hide every panel (the sim's and this one) to look at the storm. H toggles;
  // a small faint button stays in the corner to bring them back.
  // One toggle for all the instruments, in the screen's corner rather than inside one of them (in
  // the radar box it read as hiding only the radar): "Hide instruments" / "Show instruments".
  const showBtn = document.createElement("button");
  showBtn.textContent = "Hide instruments (H)";
  showBtn.title = "Hide or show every panel: the radar, the controls and the readouts (H)";
  showBtn.style.cssText = "position:fixed;right:10px;top:8px;z-index:1001;display:block;font:11px system-ui;cursor:pointer;opacity:.35;background:rgba(10,12,16,.6);color:#cfd6de;border:1px solid #445;border-radius:4px;padding:3px 7px";
  showBtn.onmouseenter = () => (showBtn.style.opacity = "1");
  showBtn.onmouseleave = () => (showBtn.style.opacity = ".35");
  let instrumentsHidden = false;
  const setInstruments = (hidden: boolean): void => {
    instrumentsHidden = hidden;
    const v = hidden ? "hidden" : "";
    for (const el of document.querySelectorAll<HTMLElement>(".lil-gui.root, .left-col, .bottom-col, .probe-hint")) el.style.visibility = v;
    box.style.visibility = v;
    showBtn.textContent = hidden ? "Show instruments (H)" : "Hide instruments (H)";
    placeShowBtn();
  };
  // (at the top, beside the controls panel while it shows, clear of the panel and of the sim's hint
  // bar along the bottom; in the corner once everything is hidden)
  function placeShowBtn(): void {
    const panel = document.querySelector<HTMLElement>(".lil-gui.root");
    showBtn.style.right = !instrumentsHidden && panel ? `${Math.round(window.innerWidth - panel.getBoundingClientRect().left) + 8}px` : "10px";
  }
  window.addEventListener("resize", placeShowBtn);
  setTimeout(placeShowBtn, 1500); // (after the sim has built its panel)
  showBtn.onclick = () => setInstruments(!instrumentsHidden);
  window.addEventListener("keydown", (e) => {
    if (e.code !== "KeyH" || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    setInstruments(!instrumentsHidden);
  });
  // Views: one-click camera presets, the chaser and reference views and the review gallery's angles
  // (critique/round8-distance), all relative to the storm, which moves: 35 km at the eight compass
  // bearings at ground level, 60 km E and SE, an aerial view and a view from above.
  const viewSel = document.createElement("select");
  viewSel.title = "Camera views (relative to the storm)";
  const VIEWS: [string, () => void][] = [
    ["Start view (town)", () => goStartView()],
    ["Chaser (wall cloud)", () => chase.click()],
    ["Reference (12 km SE)", () => ref.click()],
    ...(["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const).map((d, i) => [`35 km ${d}`, () => stormView(i * 45, 35, 0.3, 4)] as [string, () => void]),
    ["60 km E", () => stormView(90, 60, 0.3, 4)],
    ["60 km SE", () => stormView(135, 60, 0.3, 5)],
    ["Aerial: 45 km SSE, 7 km up", () => stormView(150, 45, 7, 3)],
    ["From above: 30 km up", () => setStormView([3, 30, -14], [3, 0, 1.5])],
  ];
  viewSel.innerHTML = `<option value="">📷 Views…</option>` + VIEWS.map(([n], i) => `<option value="${i}">${n}</option>`).join("");
  viewSel.onchange = () => {
    const v = VIEWS[Number(viewSel.value)];
    viewSel.value = "";
    v?.[1]();
  };
  // The sim's opening view: over the town centre, looking toward where the tornado spawns, tilted up
  // toward the cloud base (the sim's own startView, REND-17), from the spawn point it had at start.
  let startSpawn: { x: number; z: number; dx: number; dz: number } | null = null;
  let curBase = 1200;
  function goStartView(): void {
    const view = host.view;
    if (!view || !startSpawn) return;
    const v = startView({ x: 0, z: 0 }, { x: startSpawn.x, z: startSpawn.z }, { x: startSpawn.dx, z: startSpawn.dz }, curBase);
    view.setView(v.camera, v.target);
  }
  // (storm frame: km east, km up, km north; aimed at the storm's middle, 3 km E and 1.5 km N of the
  // mesocyclone)
  function setStormView(p: [number, number, number], t: [number, number, number]): void {
    const view = host.view;
    const tw = stormParams.toWorld;
    if (view && tw) view.setView(tw(...p), tw(...t));
  }
  function stormView(bearing: number, dist: number, h: number, th: number): void {
    const r = (bearing * Math.PI) / 180;
    setStormView([3 + dist * Math.sin(r), h, 1.5 + dist * Math.cos(r)], [3, th, 1.5]);
  }
  const btns = document.createElement("div");
  btns.style.cssText = "display:flex;gap:4px;margin-bottom:4px";
  btns.append(viewSel);
  // Life-cycle controls: on/off, play/pause, speed, a timeline to scrub, and the stage.
  const lcRow = document.createElement("div");
  lcRow.style.cssText = "display:flex;gap:4px;align-items:center;margin-bottom:3px";
  lcRow.innerHTML = `<label title="Whole-storm life cycle: from a young cumulonimbus to the anvil drifting off"><input type="checkbox"> Life cycle</label>
    <button title="Play / pause" style="font:11px system-ui;cursor:pointer;width:24px">⏸</button>
    <select title="Storm speed: how fast the build-up and decay run, in storm minutes per second"><option value="30">½ storm min per second</option><option value="60" selected>1 storm min per second</option><option value="120">2 storm min per second</option><option value="300">5 storm min per second</option></select>`;
  const lcChk = lcRow.querySelector("input")!;
  const lcPlay = lcRow.querySelector("button")!;
  const lcSpeed = lcRow.querySelector("select")!;
  const lcSlider = document.createElement("input");
  lcSlider.type = "range";
  const TL = () => LCS;
  lcSlider.min = String(TL().start);
  lcSlider.max = String(TL().end);
  lcSlider.step = "0.5";
  lcSlider.style.cssText = "width:226px;display:none;margin:0 0 2px";
  const lcLabel = document.createElement("div");
  lcLabel.style.cssText = "font-size:10px;opacity:.85;margin-bottom:4px;max-width:230px;display:none";
  let scrubbing = false;
  lcChk.onchange = () => {
    const lc = stormParams.lifecycle;
    lc.on = lcChk.checked;
    lcSlider.style.display = lcLabel.style.display = lc.on ? "" : "none";
    if (!lc.on && clock.phase === "running") {
      // turned off mid-tornado: the life cycle's tornado goes with it (the sim's Restart puts it
      // back to waiting, no tornado)
      [...document.querySelectorAll("button")].find((x) => /Restart tornado/.test(x.textContent ?? ""))?.click();
      clock.phase = "none";
    }
    if (lc.on) {
      // from the beginning, paused: Play runs it, and the tornado spawns when the clock reaches it
      lcSeek(TL().start);
      lc.playing = false;
      setSimSpeed("Paused");
    } else {
      setSimSpeed("1×");
      // back to the mature storm: rebuild the clouds at its stage (left alone, the parcels stayed
      // wherever the life cycle had them, a young cumulus at minute 0, and grew on from there)
      needWarm = true;
      radarAt = -1e9;
    }
    syncPanel();
  };
  // One clock: play/pause and the speed drive the storm's time-lapse AND the sim's own speed (the
  // tornado stage runs on the sim's clock), so there is one pause and one speed, not two of each.
  const simRow = (name: string): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>(".lil-gui .controller")].find((c) => (c.querySelector(".name")?.textContent ?? "").trim().startsWith(name));
  const setSimSpeed = (label: string): void => {
    const sel = simRow("Sim speed")?.querySelector("select");
    const o = sel ? [...sel.options].find((x) => x.text === label) : undefined;
    if (sel && o && sel.value !== o.value) {
      sel.value = o.value;
      sel.dispatchEvent(new Event("change"));
    }
  };
  // (two speeds: the storm's build-up and decay run as a time-lapse, the tornado on the sim's own
  // clock in real time; one speed for both tied the tornado to the time-lapse's setting)
  const torSel = document.createElement("select");
  torSel.title = "Tornado speed: how fast the sim runs while the tornado is on the ground";
  for (const [v, t] of [["0.25×", "¼× real time"], ["0.5×", "½× real time"], ["1×", "Real time"], ["2×", "2× real time"], ["4×", "4× real time"]]) torSel.append(new Option(t, v));
  torSel.value = "1×";
  const tornadoSpeed = (): string => torSel.value;
  lcPlay.onclick = () => {
    const lc = stormParams.lifecycle;
    lc.playing = !lc.playing;
    if (lc.on) setSimSpeed(lc.playing ? tornadoSpeed() : "Paused");
  };
  lcSpeed.onchange = () => {
    const lc = stormParams.lifecycle;
    lc.speed = Number(lcSpeed.value);
  };
  torSel.onchange = () => {
    const lc = stormParams.lifecycle;
    if (lc.on && lc.playing) setSimSpeed(tornadoSpeed());
  };
  lcSlider.oninput = () => {
    scrubbing = true;
    lcSeek(Number(lcSlider.value));
  };
  lcSlider.onchange = () => (scrubbing = false);
  lcUI = (g: Growth): void => {
    const lc = stormParams.lifecycle;
    lcPlay.textContent = lc.playing ? "⏸ Pause" : "▶ Play";
    if (!lc.on) { syncSimSpeedTop(); return; } // (the sim's speed can change elsewhere: keep the top row in step)
    if (!scrubbing) lcSlider.value = String(lc.min);
    const h = Math.floor(lc.min / 60);
    const m = Math.floor(lc.min % 60);
    const st = `${h}:${String(m).padStart(2, "0")}`;
    headlineSet(g.stage, lc.min < TL().torStart
      ? `Storm time ${st} · tornado in about ${Math.max(1, Math.round(TL().torStart - lc.min))} min`
      : clock.phase === "running" ? `Storm time ${st} · tornado on the ground` : `Storm time ${st}`);
    // the speed in use stands out: the tornado's while it is on the ground, the storm's otherwise
    const rt = clock.phase === "running";
    stormSpLbl.style.color = rt ? DIM : "#eef1f4";
    torSpLbl.style.color = rt ? "#eef1f4" : DIM;
  };

  // ---- Layout ----
  // Storm controls (in the sim's right panel, at the top, which is renamed "Storm controls"): the
  // storm on/off and type, the life cycle with its one play/pause and speed, the timeline and stage,
  // and Restart storm. The radar keeps its own corner panel with its product and the camera buttons;
  // the renderer's testing switches go in a collapsed "Rendering (advanced)" section.
  const stormSec = document.createElement("div");
  stormSec.style.cssText = "padding:8px 10px 10px;display:flex;flex-direction:column;gap:7px;font:12px system-ui;color:#cfd6de;border-bottom:1px solid rgba(255,255,255,.12)";
  const ACC = "#5aa9ff", DANGER = "#ff7a7a", DIM = "#8e97a3";
  const btnCss = "font:12px system-ui;cursor:pointer;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:4px 10px;width:auto;flex:0 0 auto";
  const mk = (tag: string, css: string, text = ""): HTMLElement => {
    const e = document.createElement(tag);
    e.style.cssText = css;
    e.textContent = text;
    return e;
  };
  // 1. what the storm does: one three-way switch (it was two checkboxes, Storm and Life cycle)
  type Mode = "off" | "mature" | "life";
  const seg = mk("div", "display:grid;grid-template-columns:repeat(3,1fr);gap:3px;background:#1b1e24;padding:3px;border-radius:5px");
  const segBtns = new Map<Mode, HTMLElement>();
  for (const [m, label] of [["off", "Off"], ["mature", "Mature storm"], ["life", "Full life cycle"]] as [Mode, string][]) {
    const b = mk("div", "text-align:center;padding:5px 0;border-radius:4px;cursor:pointer;user-select:none", label);
    b.title = m === "off" ? "No storm: the sim's own sky" : m === "mature" ? "A fully grown storm; spawn its tornado yourself" : "The storm grows from a cumulus; its tornado comes on its own";
    b.onclick = () => setMode(m);
    segBtns.set(m, b);
    seg.append(b);
  }
  const mode = (): Mode => (!stormParams.enabled ? "off" : stormParams.lifecycle.on ? "life" : "mature");
  function setMode(m: Mode): void {
    if (m === mode()) return;
    stormParams.enabled = m !== "off";
    chk!.checked = stormParams.enabled;
    const wantLife = m === "life";
    if (wantLife !== stormParams.lifecycle.on) {
      lcChk.checked = wantLife;
      lcChk.onchange?.(new Event("change"));
    }
    syncPanel();
  }
  // 2. where the storm is: the stage as a headline, the time and what's next under it
  const headline = mk("div", "font-size:16px;font-weight:500;color:#eef1f4;line-height:1.2");
  const subline = mk("div", `color:${DIM}`);
  // 3. the timeline, its stages marked where they fall
  lcSlider.style.cssText = "width:100%;margin:0";
  const marks = mk("div", "position:relative;height:13px;font-size:10px");
  const markAt = (min: number, label: string, color: string): void => {
    const x = (100 * (min - LCS.start)) / (LCS.end - LCS.start);
    const t = mk("span", `position:absolute;left:${x}%;transform:translateX(-50%);white-space:nowrap;color:${color}`, label);
    const tick = mk("span", `position:absolute;left:${x}%;top:-14px;height:6px;border-left:${color === DANGER ? 2 : 1}px solid ${color}`);
    marks.append(tick, t);
  };
  markAt(21, "Anvil", DIM);
  markAt(LCS.wallStart, "", DIM); // (a tick only: its label ran into "Tornado")
  markAt(LCS.torStart, "Tornado", DANGER);
  markAt(LCS.decayStart, "Decay", DIM);
  const timeline = mk("div", "display:flex;flex-direction:column;gap:2px");
  timeline.append(lcSlider, marks);
  // 4. playback: restart, play/pause (labelled), jump to just before the tornado
  const restartBtn = mk("button", btnCss, "⏮");
  restartBtn.title = "Restart the storm: minute 0, paused";
  restartBtn.onclick = () => {
    if (clock.phase === "running") [...document.querySelectorAll("button")].find((x) => /Restart tornado/.test(x.textContent ?? ""))?.click();
    lcSeek(TL().start);
    stormParams.lifecycle.playing = false;
    setSimSpeed("Paused");
  };
  lcPlay.style.cssText = btnCss + ";min-width:78px";
  const jumpBtn = mk("button", btnCss, "Jump to tornado");
  jumpBtn.title = "Skip to a minute before the tornado forms";
  jumpBtn.onclick = () => lcSeek(LCS.torStart - 1);
  const transport = mk("div", "display:flex;gap:6px;align-items:center");
  transport.append(restartBtn, lcPlay, jumpBtn);
  // 5. speed in storm time (real time during the tornado, when the clock follows the sim)
  const speedRow = mk("div", "display:flex;align-items:center;justify-content:space-between;gap:8px");
  lcSpeed.style.cssText = "font:12px system-ui;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:2px 4px";
  // (one Speed row at the top in every mode: the storm's time-lapse speed in the life cycle, the
  // sim's own speed otherwise; the sim's "Sim speed" row further down is hidden, its select kept)
  const simSpeedTop = mk("select", "font:12px system-ui;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:2px 4px") as HTMLSelectElement;
  simSpeedTop.title = "Speed up, slow down or pause the simulation.";
  simSpeedTop.onchange = () => setSimSpeed(simSpeedTop.selectedOptions[0]?.text ?? "1×");
  const syncSimSpeedTop = (): void => {
    const sel = simRow("Sim speed")?.querySelector("select");
    if (!sel) return;
    if (simSpeedTop.options.length !== sel.options.length)
      simSpeedTop.replaceChildren(...[...sel.options].map((o) => new Option(o.text, o.text)));
    const cur = sel.selectedOptions[0]?.text;
    if (cur && simSpeedTop.value !== cur) simSpeedTop.value = cur;
  };
  const spLbl = mk("span", `color:${DIM}`, "Speed");
  const stormSpLbl = mk("span", `color:${DIM}`, "Storm speed");
  stormSpLbl.title = "The build-up and decay, as a time-lapse";
  speedRow.append(spLbl, stormSpLbl, lcSpeed, simSpeedTop);
  const torSpRow = mk("div", "display:flex;align-items:center;justify-content:space-between;gap:8px");
  const torSpLbl = mk("span", `color:${DIM}`, "Tornado speed");
  torSpLbl.title = "While the tornado is on the ground: the sim's own clock";
  torSel.style.cssText = lcSpeed.style.cssText;
  torSpRow.append(torSpLbl, torSel);
  // 6. storm type in plain words
  const typeHead = mk("div", `color:${DIM};margin-top:2px`, "Storm type");
  const types = mk("div", "display:grid;grid-template-columns:repeat(3,1fr);gap:5px");
  const typeCards = new Map<string, HTMLElement>();
  for (const [v, name, desc] of [["LP", "LP", "Low-precipitation: little rain, clear view"], ["Classic", "Classic", "Hook echo, clear slot"], ["HP", "HP", "High-precipitation: rain-wrapped tornado"]]) {
    const c = mk("div", "border-radius:5px;padding:5px 6px;cursor:pointer;user-select:none");
    c.append(mk("div", "font-weight:500;color:#eef1f4", name!), mk("div", `font-size:10px;color:${DIM};line-height:1.25`, desc!));
    c.title = v === "LP" ? "Low-precipitation (LP) supercell" : v === "HP" ? "High-precipitation (HP) supercell" : "Classic supercell";
    c.onclick = () => {
      selP!.value = v!;
      selP!.onchange?.(new Event("change"));
      syncPanel();
    };
    typeCards.set(v!, c);
    types.append(c);
  }
  const lifeOnly = [headline, subline, timeline, transport];
  (chk!.parentElement as HTMLElement).style.display = "none"; // (the Off / Mature / Full switch replaces it)
  (selP as HTMLElement).style.display = "none"; // (the storm type cards replace it)
  stormSec.append(mk("div", "font-size:13px;font-weight:500;color:#eef1f4", "Storm"), seg, speedRow, torSpRow, headline, subline, timeline, transport, typeHead, types);
  // the tornado's own settings follow under their own heading
  const torHead = mk("div", "padding:8px 10px 2px;font:500 13px system-ui;color:#eef1f4", "Tornado");
  // radar corner: cameras, the stage line, and the radar under its own header (Radar + product).
  // (the product menu sat on the scope itself and covered the echo; the "Rendering (advanced)"
  // section, the renderer's testing switches, is gone: its defaults stay as they were)
  const radarWrap = document.createElement("div");
  radarWrap.style.cssText = "display:inline-flex;flex-direction:column;gap:3px";
  const radarHead = document.createElement("div");
  radarHead.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:#cfd6de";
  const radarName = document.createElement("span");
  radarName.textContent = "Radar";
  radarName.style.cssText = "font-weight:500";
  selR!.title = "Radar product";
  selR!.style.cssText = "font:11px system-ui;background:#2b2f37;color:#e6e9ee;border:1px solid #4a5060;border-radius:4px;padding:1px 3px";
  radarHead.append(radarName, selR!);
  radarWrap.append(radarHead, canvas);
  box.append(btns, title, radarWrap);
  document.body.appendChild(box);
  // the tornado's preset is "Tornado strength" (its EF rating); with the life cycle on, Spawn and Restart tornado give
  // way to the storm's own clock and Restart storm, and the sim's Sim speed to the storm's speed
  let stormBase = 1200; // m: the storm owns the cloud base (a tornado preset no longer resets it)
  function setStormBase(m: number): void {
    stormBase = m;
    const baseIn = simRow("Cloud base height")?.querySelector("input");
    if (!baseIn) return;
    baseIn.value = String(Math.round(m));
    for (const e of ["input", "change", "blur"]) baseIn.dispatchEvent(new Event(e, { bubbles: true }));
  }
  function headlineSet(a: string, b: string): void {
    if (headline.textContent !== a) headline.textContent = a;
    if (subline.textContent !== b) subline.textContent = b;
  }
  // (showing an element again puts back its own display: "" turned the grids and flex rows to blocks)
  const showEl = (e: HTMLElement, on: boolean): void => {
    if (e.dataset.d === undefined) e.dataset.d = e.style.display === "none" ? "" : e.style.display;
    e.style.display = on ? e.dataset.d : "none";
  };
  function syncPanel(): void {
    const on = stormParams.lifecycle.on;
    const m = mode();
    for (const n of ["🌪", "↻ Restart tornado"]) {
      const r = simRow(n);
      if (r) r.style.display = on ? "none" : "";
    }
    const simSp = simRow("Sim speed");
    if (simSp) simSp.style.display = "none"; // (shown at the top instead)
    showEl(lcSpeed, on);
    showEl(stormSpLbl, on);
    showEl(spLbl, !on);
    showEl(torSpRow, on);
    showEl(simSpeedTop, !on);
    syncSimSpeedTop();
    for (const [k, b] of segBtns) {
      const sel = k === m;
      b.style.background = sel ? "#2f3540" : "transparent";
      b.style.color = sel ? "#eef1f4" : "#8e97a3";
      b.style.fontWeight = sel ? "500" : "400";
      b.style.boxShadow = sel ? "inset 0 0 0 1px #4a5060" : "none";
    }
    for (const e of lifeOnly) showEl(e, on);
    if (m === "mature") {
      showEl(headline, true);
      showEl(subline, true);
      headlineSet("Mature storm", "Fully grown and steady · spawn its tornado below");
    }
    showEl(typeHead, m !== "off");
    showEl(types, m !== "off");
    for (const [v, c] of typeCards) {
      const sel = v === selP!.value;
      c.style.border = sel ? "2px solid #5aa9ff" : "1px solid #3a404c";
      c.style.padding = sel ? "4px 5px" : "5px 6px";
    }
  }
  const mountPanel = (): void => {
    const root = document.querySelector<HTMLElement>(".lil-gui.root");
    const kids = root?.querySelector<HTMLElement>(":scope > .children");
    const t = root?.querySelector<HTMLElement>(":scope > .title");
    if (!root || !kids || !t || !simRow("Preset")) {
      setTimeout(mountPanel, 200);
      return;
    }
    t.textContent = "Storm controls";
    kids.insertBefore(stormSec, kids.firstChild);
    kids.insertBefore(torHead, stormSec.nextSibling);
    const pName = simRow("Preset")!.querySelector(".name");
    if (pName) pName.textContent = "Tornado strength";
    const baseRow = simRow("Cloud base height");
    const baseIn = baseRow?.querySelector("input");
    baseIn?.addEventListener("change", () => (stormBase = Number(baseIn.value) || stormBase));
    const presetSel = simRow("Tornado strength")?.querySelector("select");
    presetSel?.addEventListener("change", () => {
      if (!stormParams.enabled || !baseIn) return;
      // the tornado presets carry their own (low) cloud base: put the storm's back
      setTimeout(() => {
        baseIn.value = String(stormBase);
        for (const e of ["input", "change", "blur"]) baseIn.dispatchEvent(new Event(e, { bubbles: true }));
      }, 0);
    });
    // the storm owns the cloud base: the type's rain-free base (Classic 1.2 km) from the start
    if (stormParams.enabled) setStormBase(PRESETS[stormParams.preset].baseH * 1000);
    syncPanel();
  };
  mountPanel();
  document.body.appendChild(showBtn);
  const rctx = canvas.getContext("2d")!;

  // Storm frame: origin O (world m) and heading φ, from the sim's tornado.
  const stormHeading = new StormHeading();
  // The radar stands on the ground: put down once, ~50 km SW of the storm (model.ts RADAR_SITE), it
  // stays there (world metres) while the storm moves past and turns with its track; it was carried
  // along at a fixed offset in the storm's frame.
  let radarWorld: THREE.Vector3 | null = null;
  // The sim's lofted debris for the radar (its debris signature): every airborne piece, as the
  // real objects it stands for, binned on a 100 m grid round the tornado (storm-relative km). Each
  // adds its mean backscatter cross-section, tumbling: a quarter of its surface (2 faces, so half
  // a face) times its power reflectivity |R|² at 10.7 cm. |R| is the bulk dielectric value
  // (√ε-1)/(√ε+1), or less for a sheet much thinner than the wavelength, π t (ε-1)/λ; steel
  // reflects all of it. Weighted by where the piece sits in the beam's vertical pattern.
  const EPS: Record<string, number> = { siding: 3.0, shingle: 3.0, glass: 6.0, chunk: 4.0, garagePanel: Infinity, garageDoor: Infinity };
  const reflect = (kind: string, t: number): number => {
    const e = EPS[kind] ?? 2.5; // wood, OSB, framed panels (damp wood ~2-3)
    if (!isFinite(e)) return 1;
    const r = Math.min((Math.sqrt(e) - 1) / (Math.sqrt(e) + 1), (Math.PI * t * (e - 1)) / 0.107);
    return r * r;
  };
  const DEB: DebrisEcho = { grid: new Float32Array(120 * 120), x0: 0, y0: 0, size: 12, n: 120 };
  const debP = new THREE.Vector3();
  const debrisEcho = (site: [number, number], st: StormState): DebrisEcho | undefined => {
    const pieces = host.debris();
    DEB.grid.fill(0);
    DEB.x0 = st.torPos[0] - DEB.size / 2;
    DEB.y0 = st.torPos[1] - DEB.size / 2;
    const cell = DEB.size / DEB.n;
    let any = false;
    for (const pc of pieces) {
      if (pc.resting || pc.grounded || pc.hidden || pc.pos.y < 2) continue;
      debP.set(pc.pos.x, pc.pos.y, pc.pos.z).applyMatrix4(w2s); // km, storm frame (e, h, -n)
      const ex = debP.x, ny = -debP.z;
      const ci = Math.floor((ex - DEB.x0) / cell), cj = Math.floor((ny - DEB.y0) / cell);
      if (ci < 0 || cj < 0 || ci >= DEB.n || cj >= DEB.n) continue;
      const dims = pc.def?.dims ?? (DEBRIS_KINDS as Record<string, { dims: readonly number[] }>)[pc.kind]?.dims ?? [0.3, 0.3, 0.01];
      const sigma = 0.5 * dims[0]! * dims[1]! * reflect(pc.kind, dims[2]!) * pc.represents;
      const w = debrisBeamWeight(pc.pos.y / 1000, Math.hypot(ex - site[0], ny - site[1]));
      if (w < 1e-4) continue;
      DEB.grid[cj * DEB.n + ci]! += sigma * w;
      any = true;
    }
    return any ? DEB : undefined;
  };
  const rot = new THREE.Matrix4();
  const w2s = new THREE.Matrix4();
  const s2w = new THREE.Matrix4();
  const tmp = new THREE.Matrix4();
  const sunW = new THREE.Vector3(-3000, 1500, 2000).normalize(); // the sim's sun (environment.ts)
  const prevVP = new THREE.Matrix4();
  const prevS2W = new THREE.Matrix4();
  let havePrev = false;
  let frame = 0;
  let lastKey = "";
  let lastTime = -1;
  let radarAt = 0;
  let precipPending = false;
  let funnelInfo = "";

  // Storm frame (km: east, up, -north) → world metres.
  const toWorld = (e: number, h: number, n: number) => new THREE.Vector3(e, h, -n).applyMatrix4(s2w);
  stormParams.toWorld = (e, h, n) => { const v = toWorld(e, h, n); return { x: v.x, y: v.y, z: v.z }; };
  stormParams.chaserView = () => {
    // ~6 km south-east of the mesocyclone at ground level, looking at the wall cloud: the tail
    // cloud runs off to the right along the edge of the rain.
    const p = toWorld(4.2, 0.02, -4.8);
    const t = toWorld(0.9, 0.45, 0.6); // the wall cloud (structure: model.ts skeleton().wall)
    return { position: { x: p.x, y: 20, z: p.z }, target: { x: t.x, y: t.y, z: t.z } };
  };

  stormParams.referenceView = () => {
    // The classic view: 12 km south-east of the updraft, looking north-west. Updraft and wall
    // cloud on the left, rain core on the right, the anvil overhead running off to the right.
    const p = toWorld(1.6 + 8.5, 0.002, -0.5 - 8.5);
    const t = toWorld(1.6, 2.2, 1.0);
    return { position: { x: p.x, y: 2, z: p.z }, target: { x: t.x, y: t.y, z: t.z } };
  };

  // Whole-storm life cycle. The storm clock (minutes) runs time-lapse; when it reaches the tornado
  // stage the sim's tornado is spawned and the clock follows the sim's own time 1:1 while it runs
  // (so the damage physics is unchanged), then the time-lapse resumes. clock.animT drives the clouds'
  // motion: a 6x time-lapse outside the tornado, the sim's time during it.
  const clock = stormParams.lifecycle;
  let lcLastReal = performance.now();
  let needWarm = true; // the parcel clouds must be (re)built up to the storm's time
  const spawnTornado = (): void => {
    // (an enabled one: while a tornado runs the Spawn button is disabled, so it restarts instead)
    const bs = [...document.querySelectorAll("button")].filter((x) => /Spawn tornado|Restart tornado/.test(x.textContent ?? "") && !x.disabled);
    (bs.find((x) => /Spawn/.test(x.textContent ?? "")) ?? bs[0])?.click();
  };
  /** The storm clock's frame (src/sim/stormClock.ts). */
  const lcStep = (snap: SimSnapshot): Growth => {
    const now = performance.now();
    const dtR = (now - lcLastReal) / 1000;
    lcLastReal = now;
    return clock.step(snap.time, snap.lifetime, dtR, spawnTornado);
  };
  /** Scrub: jump the storm clock (the tornado is spawned again only when play crosses its time). */
  const lcSeek = (min: number): void => {
    clock.seek(min, spawnTornado);
    needWarm = true;
    radarAt = -1e9; // the echo at the new time, before the clouds are rebuilt
  };

  /** The storm's structure at growth g: the preset scaled by how far the storm has grown (or decayed). */
  const buildState = (g: Growth, life: number, preset: (typeof PRESETS)[PresetName], baseH: number) => {
      // Phase 9: the storm at this point of its life, from src/core/storm (Spec 11)
      const rMaxM = host.params().rMax;
      const r = stormAt(g, life, preset, baseH, rMaxM);
      U.uRfd.value = ((g as Partial<SimpleGrowth>).rfd ?? 0) * (1 - g.decay);
      return r;
  };
  /** How far (km) the wall cloud hangs below the base (see uWallGrow below). */
  const wallLowerOf = (st: StormState, g: Growth): number => 0.5 * st.wallGrow * Math.min(1, 0.9 * st.preset.baseH) * (1 - Math.min(1, g.decay * 2));

  // The simple renderer: cloud parcels (simpleClouds.ts) drawn straight into the sim's scene.
  const clouds = createSimpleClouds();
  let cpuMs = 0;
  stormParams.info = () => {
    let pmax = 0, smax = 0, sx = 0, sy = 0, sw = 0;
    for (let i = 0; i < pGrid.length; i++) pmax = Math.max(pmax, pGrid[i]!);
    for (let j = 0; j < PGRID.n; j++) for (let i = 0; i < PGRID.n; i++) {
      const v = pSlot[j * PGRID.n + i]!;
      smax = Math.max(smax, v);
      if (v > 0.3) { const x = PGRID.x0 + (i + 0.5) * PGRID.size / PGRID.n, y = PGRID.y0 + (j + 0.5) * PGRID.size / PGRID.n; sx += x * v; sy += y * v; sw += v; }
    }
    // the clear slot: its peak strength, its centre and area (km, km^2) where it exceeds 0.3
    const cell = (PGRID.size / PGRID.n) ** 2;
    let area = 0; for (let i = 0; i < pSlot.length; i++) if (pSlot[i]! > 0.3) area += cell;
    return { ...clouds.info(), cpuMs: +cpuMs.toFixed(2), pmax: +pmax.toFixed(2), slot: { max: +smax.toFixed(2), x: sw ? +(sx / sw).toFixed(1) : null, y: sw ? +(sy / sw).toFixed(1) : null, area: +area.toFixed(1) } };
  };
  /** Rebuild the parcel storm up to minute `min`: its last 40 storm minutes at 6 s steps. */
  const warm = (min: number, torMin: number, baseH: number, torLife: number | null): void => {
    clouds.reset(1);
    // from 40 storm minutes before (before the start, the start's state: the cumulus already there)
    for (let t = min - 40; t < min; t += 0.1) {
      const gt = growthSimple(t, torMin, torLife);
      const { pm, st } = buildState(gt, gt.life, PRESETS[stormParams.preset], baseH);
      clouds.step(6, { g: gt, st, baseH, wallLower: 1.4 * wallLowerOf(st, gt), flank: pm.flank, precip: pGrid, slot: pSlot });
    }
  };

  /** The simple renderer's frame: step the parcels, then draw them in the sim's own pass. */
  /** Advance the parcel storm this frame (or rebuild it after a jump in time). */
  const stepParcels = (snap: SimSnapshot, g: Growth, st: StormState, flank: number): CloudEnv => {
    const baseH = st.preset.baseH;
    // (the parcel wall cloud hangs deeper than the volume renderer's: up to ~0.7 km, a block)
    const E: CloudEnv = { g: g as SimpleGrowth, st, baseH, wallLower: 1.4 * wallLowerOf(st, g), flank, precip: pGrid, slot: pSlot };
    if (needWarm) {
      const torMin = (snap.lifetime > 0 ? snap.lifetime : 370) / 60;
      const lc = stormParams.lifecycle;
      warm(lc.on ? lc.min : g.min, torMin, baseH, lc.on ? null : g.life);
      needWarm = false;
      skyReset = true;
    } else {
      const c0 = performance.now();
      clouds.step(Math.min(clock.stormDt, 30), E);
      cpuMs = performance.now() - c0;
    }
    return E;
  };
  return {
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, snap: SimSnapshot): void {
      ensureTargets();
      const tor = snap.tornado;
      curBase = snap.cloudBase;
      if (!startSpawn) {
        // (as the sim's first frame placed its camera: the spawn point and the track's direction)
        const sp0 = Math.hypot(tor.velocity.x, tor.velocity.z);
        startSpawn = { x: tor.center.x, z: tor.center.z, dx: sp0 > 1e-9 ? tor.velocity.x / sp0 : 1, dz: sp0 > 1e-9 ? tor.velocity.z / sp0 : 0 };
      }
      const preset = PRESETS[stormParams.preset];
      // Lifecycle: the storm clock (the sim's tornado time drives the mature storm)
      const g = lcStep(snap);
      lcUI(g);
      const life = stormParams.lifeOverride ?? g.life; // debug: force a life stage
      // the base from the sim's setting: its snapshot keeps the old value until the sim steps (before
      // the life cycle spawns the tornado it doesn't), and the storm was built on a 400 m base
      const cbSet = host.params().cloudBase;
      const { pm, st } = buildState(g, life, preset, cbSet / 1000);

      // Heading: taken from the tornado's track as it starts, then held (src/sim/stormFrame.ts)
      const heading = stormHeading.update(tor.velocity, host.params().heading, snap.time);
      rot.makeRotationY(heading);
      // Origin: the tornado sits at the storm-frame tornado position (torPos).
      const tS = new THREE.Vector3(st.torPos[0] * 1000, 0, -st.torPos[1] * 1000).applyMatrix4(tmp.copy(rot).invert());
      const O = new THREE.Vector3(tor.center.x - tS.x, 0, tor.center.z - tS.z);
      w2s.makeScale(0.001, 0.001, 0.001).multiply(rot).multiply(tmp.makeTranslation(-O.x, 0, -O.z));
      s2w.copy(w2s).invert();
      if (!radarWorld && stormHeading.set) radarWorld = new THREE.Vector3(RADAR_SITE[0], 0, -RADAR_SITE[1]).applyMatrix4(s2w);
      sunS.copy(sunW).applyMatrix4(rot).normalize();

      // Storm uniforms.
      U.uTime.value = clock.animT;
      U.uUseFine.value = stormParams.fine ? 1 : 0;
      U.uBaseH.value = st.preset.baseH;
      U.uRainK.value = preset.rainK;
      U.uRainAnvil.value = preset.ffcTall;
      U.uStriation.value = pm.striation;
      U.uTowerScale.value = pm.towerScale;
      // The wall cloud hangs at the inflow's condensation level: rain-cooled, moister air whose
      // LCL is ~125 m lower per °C less dew-point depression, typically 2-3 °C → ~45 % of the base
      // height, at most 500 m (500 m under the 1.2 km base). The shaders lower it by 0.5·uWallGrow km.
      U.uWallGrow.value = st.wallGrow * Math.min(1, 0.9 * st.preset.baseH) * (1 - Math.min(1, g.decay * 2)); // gone in decay
      U.uMesoAng.value = (clock.animT * st.mesoV * g.mesoK) / 1500;
      U.uMesoV.value = st.mesoV * g.mesoK;
      U.uTorVm.value = tor.vMax;
      U.uTorRk.value = Math.max(tor.rMax, 1) / 1000;
      U.uFlank.value = pm.flank;
      U.uTop.value = g.towerTop;
      U.uOvershoot.value = g.overshoot;
      (U.uAnvil.value as THREE.Vector3).set(...g.anvil);
      U.uRainGround.value = g.rainGround;
      U.uInflowK.value = g.inflowK;
      U.uDecay.value = g.decay;
      U.uShelf.value = g.shelf;
      U.uTowerFade.value = g.towerFade;
      U.uAnvilFade.value = g.anvilFade;
      applySkeleton(U, st.sk);

      // Tornado: the sim's condensation-funnel physics sets the radius at each height.
      const cb = snap.cloudBase;
      const R = Math.max(tor.rMax, 1);
      // Condensation: Δp(r) ≥ ρ·g·(H − z). The sim takes Δp from the swirl aloft and H as the
      // ambient cloud base. "inflow" takes the swirl near the ground (the wind model's overshoot,
      // which is what makes the ground winds) and H as the wall cloud's base: the inflow feeding
      // the tornado is moist, rain-cooled air that condenses lower, which is why wall clouds hang low.
      const inflow = stormParams.funnel === "inflow";
      const fs = inflow ? { ...tor, vMax: tor.vMax * tor.overshoot } : tor;
      const lowering = 500 * U.uWallGrow.value; // m, as the shaders lower the wall cloud
      const H = inflow ? cb - lowering : cb;
      const bottom = funnelBottom(fs, H);
      // in the life cycle the funnel shows only while the tornado stage runs
      const on = tor.vMax > 1 && bottom < H - 10 && (!stormParams.lifecycle.on || clock.phase === "running");
      let rMin = 1e9;
      let rMaxF = 0;
      for (let i = 0; i < 24; i++) {
        const z = (i / 23) * cb;
        // cap the flare at 2.2 R where it merges into the wall cloud (1.6 R made straight-sided cups)
        // Parcels: above the condensation level (the wall cloud's bottom) the wall cloud is the
        // cloud; the funnel runs only ~300 m up into it so the two join. Its flare is modest and
        // never reaches past the wall cloud's edge (at its full 2.2 R up to the base, a wide
        // tornado's funnel stuck out of the side of the wall cloud as a bright ragged mass).
        const parcelWall = inflow;
        const [wcx, wcy, wcr] = st.sk.wall;
        const room = wcr - Math.hypot(st.torPos[0] - wcx, st.torPos[1] - wcy) - 0.15; // km
        const cap = parcelWall ? Math.max(0.05, Math.min(1.3 * R / 1000, room)) * 1000 : 2.2 * R;
        const r = on && z >= bottom && !(parcelWall && z > H + 300) ? funnelRadius(z, fs, H, cap) : 0;
        TOR.uFunR.value[i] = r / 1000;
        if (r > 0) rMin = Math.min(rMin, r);
        rMaxF = Math.max(rMaxF, r);
      }
      TOR.uTorA.value.set(st.torPos[0], st.torPos[1], cb / 1000, 0);
      (stormParams as unknown as { torPos: number[] }).torPos = [st.torPos[0], st.torPos[1]]; // (console debugging)
      TOR.uTorB.value.set(Math.max(rMin, 15) / 1000, rMaxF / 1000, 1, on ? 1 : 0);
      // Debris cloud: grows with the wind. For a strong tornado the lofted debris column rises
      // to meet the condensation funnel's tip; a weak one only raises a low dust whirl.
      const dustOn = Math.min(1, Math.max(0, (tor.vMax - 25) / 35));
      const meet = Math.min(bottom + 80, cb * 0.9);
      const dustTop = (0.12 * R + (meet - 0.12 * R) * Math.pow(dustOn, 0.7)) / 1000;
      TOR.uTorC.value.set(R / 1000, dustTop, dustOn, 0);
      TOR.uSpin.value = (tor.rotation * tor.vMax) / R;
      funnelInfo = `funnel tip ${Math.round(bottom)} m · Δp ${(centralDeficit(fs) / 1000).toFixed(1)} kPa · base ${Math.round(H)} m`;

      // Precip grid + radar, a few times a second.
      const now = performance.now();
      if (!stormParams.skip.precip && (now - radarAt > 400 || frame === 0)) {
        radarAt = now;
        precipGrid(st, snap.time, pGrid, pSlot, pRadar);
        precipPending = true; // uploaded when a bake pass starts (see below)
        const cp = camera.position.clone().applyMatrix4(w2s);
        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd).applyMatrix4(rot);
        // the radar sees the sim's own tornado: its live peak speed aloft and core radius (with the
        // spin-up and rope-out), outer decay and spin sense; none before it is spawned (time held at 0)
        st.torV = snap.time > 0 ? tor.vMax : 0;
        st.tor = { rMax: tor.rMax, alpha: tor.alpha, reach: outerReach(tor), rotation: tor.rotation };
        (stormParams as unknown as { radarState: unknown }).radarState = st; // (console checks)
        const siteS = radarWorld ? radarWorld.clone().applyMatrix4(w2s) : null;
        const site2: [number, number] = siteS ? [siteS.x, -siteS.z] : RADAR_SITE;
        drawRadar(rctx, pRadar, st, stormParams.radar, { x: cp.x, y: -cp.z, yaw: Math.atan2(fwd.x, -fwd.z) }, stormParams.structure, pSlot, site2, debrisEcho(site2, st));
        (stormParams as unknown as { radarSite: number[] }).radarSite = siteS ? [+siteS.x.toFixed(2), +(-siteS.z).toFixed(2)] : [...RADAR_SITE]; // (console checks)
        title.textContent = st.stage;
        // (with the life cycle on, its own stage shows in Storm controls; this one, the tornado's
        // staging, said "wall cloud lowering" at minute 0)
        title.style.display = stormParams.lifecycle.on ? "none" : "";
        title.title = `0.5° ${stormParams.radar} · ${stormParams.preset} · ${st.stage} · ${funnelInfo}`;
      }

      U.uParcels.value = 1;
      {
        // the parcel storm, splatted into the volume's grids; the volume renderer does the rest
        const E = stepParcels(snap, g, st, pm.flank);
        const d0 = performance.now();
        clouds.draw(sunS, E, camera.position.clone().applyMatrix4(w2s), "parcels");
        clouds.splat(renderer, renderOrig, parcelRT, [GRID.e0, GRID.n0, GRID.e1 - GRID.e0, GRID.n1 - GRID.n0], (l) => GRID.htop * ((l + 0.5) / GRID.nh) ** 2);
        if (stormParams.fine) clouds.splat(renderer, renderOrig, parcelFineRT, [FINE.e0, FINE.n0, FINE.size, FINE.size], (l) => (FINE.htop * (l + 0.5)) / FINE.nh);
        cpuMs += performance.now() - d0;
      }

      // Bake the volume: everything at first, then 1/8 of the layers each frame.
      // A new rain field goes to the GPU only as a bake pass starts: changed part-way through, the
      // grid's slices baked before and after it disagreed and showed as horizontal stripes.
      if (precipPending && (bakeCursor === 0 || frame === 0)) {
        for (let i = 0; i < pGrid.length; i++) {
          pHalf[2 * i] = THREE.DataUtils.toHalfFloat(pGrid[i]!);
          pHalf[2 * i + 1] = THREE.DataUtils.toHalfFloat(pSlot[i]!);
        }
        precipTex.needsUpdate = true;
        precipPending = false;
      }
      if (frame === 0) { bake(8); bake(8); } else if (!stormParams.skip.grids) bake(1);

      // Haze: the sim's fog (2.5 → 12 km) suits its small town, but it washes a 12 km-tall storm
      // 8–15 km away to flat grey. Visibility in a storm's inflow is often 20+ km, so on this page
      // the haze starts at 4 km and only completes by 60 km (the volume and the ground use the same).
      const hazeFog = scene.fog as THREE.Fog | null;
      if (hazeFog) {
        // parcel mode: the inflow air's long visibility (as the puffs had); at 60 km the whole
        // storm seen from 30-40 km was washed to a flat pale grey and its rain core to a haze
        hazeFog.near = 6000;
        hazeFog.far = 150000;
      }
      // 1. the sim's scene, with its own clouds and funnel replaced by the volume
      if (!stormParams.skip.hide) hideSimClouds(scene, true);
      const bgSave = scene.background;
      scene.background = null;
      renderer.setRenderTarget(sceneRT);
      // clear to the fog colour, not black: edge pixels the ground only partly covers are smoothed
      // with the clear colour, and black drew a dark line along the edge of the sim's ground
      const fogC = (scene.fog as THREE.Fog | null)?.color;
      renderer.setClearColor(fogC ?? new THREE.Color(0x8793a0), 1);
      renderer.clear();
      const ap = groundApron(scene);
      if (ap) scene.add(ap);
      const farSave = camera.far;
      camera.far = Math.max(farSave, APRON_FAR);
      camera.updateProjectionMatrix();
      renderOrig(scene, camera);
      if (ap) scene.remove(ap);
      scene.background = bgSave;
      if (!stormParams.skip.hide) hideSimClouds(scene, false);

      // 2. the storm volume (storm frame), with temporal accumulation
      camera.updateMatrixWorld();
      const logFar = Math.log2(camera.far + 1);
      const vu = volMat.uniforms;
      vu.tDepth!.value = sceneRT.depthTexture;
      (vu.uInvProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      (vu.uCamWorld!.value as THREE.Matrix4).multiplyMatrices(rot, camera.matrixWorld);
      (vu.uCamPos!.value as THREE.Vector3).copy(camera.position).applyMatrix4(w2s);
      vu.uLogFar!.value = logFar;
      const sf = scene.fog as THREE.Fog | null;
      if (sf) {
        (vu.uFogVol!.value as THREE.Color).copy(sf.color).multiplyScalar(renderer.toneMappingExposure);
        (vu.uFogVolKm!.value as THREE.Vector2).set(sf.near / 1000, sf.far / 1000);
      }
      (vu.uDbgV!.value as THREE.Vector4).fromArray(stormParams.debugV);
      vu.uFrame!.value = frame++ % 64;
      [volRT, volPrev] = [volPrev, volRT];
      const key = `${stormParams.preset}|${stormParams.volumeScale}`;
      if (key !== lastKey || snap.time < lastTime) resetHistory = true;
      lastKey = key;
      lastTime = snap.time;
      vu.tHist!.value = volPrev.texture;
      vu.uDepPrevOn!.value = resetHistory ? 0 : 1;
      vu.uHistW!.value = resetHistory ? 0 : 0.85;
      resetHistory = false;
      // history reprojection: storm-frame metres → world → last frame's clip space
      // The storm moves with the tornado, so a cloud point is fixed in the storm frame: map it
      // through LAST frame's storm frame to find where it was on screen.
      (vu.uPrevViewProj!.value as THREE.Matrix4).copy(prevVP).multiply(havePrev ? prevS2W : s2w).multiply(tmp.makeScale(0.001, 0.001, 0.001));
      if (!stormParams.skip.tornado) torBaker.bake();
      vu.tDepPrev!.value = depPrev.texture;
      renderer.setRenderTarget(volRT);
      if (!stormParams.skip.volume) renderOrig(volScene, fsCam);
      // this frame's scene distances, for next frame's history test
      renderer.setRenderTarget(depRT);
      renderOrig(depScene, fsCam);
      [depRT, depPrev] = [depPrev, depRT];

      // 3. composite to the screen
      const cu = compMat.uniforms;
      cu.tScene!.value = sceneRT.texture;
      cu.tDepth!.value = sceneRT.depthTexture;
      cu.tVol!.value = volRT.texture;
      (cu.uVolSize!.value as THREE.Vector2).set(volRT.width, volRT.height);
      (cu.uInvProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      (cu.uCamWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);
      (cu.uW2S!.value as THREE.Matrix4).copy(w2s);
      (cu.uSunW!.value as THREE.Vector3).copy(sunW);
      cu.uLogFar!.value = logFar;
      cu.uExposure!.value = renderer.toneMappingExposure;
      const fogObj = scene.fog as THREE.Fog | null;
      if (fogObj) {
        (cu.uFogCol!.value as THREE.Color).copy(fogObj.color);
        (cu.uFogRange!.value as THREE.Vector2).set(fogObj.near, fogObj.far);
        cu.uDbg!.value = stormParams.debug;
      }
      renderer.setRenderTarget(null);
      renderOrig(compScene, fsCam);
      stormParams.afterRender?.(renderer);

      prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      prevS2W.copy(s2w);
      camera.far = farSave;
      camera.updateProjectionMatrix();
      havePrev = true;
    },
  };
}
