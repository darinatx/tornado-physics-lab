/**
 * The parent supercell (Spec 11) drawn over the sim, tracking its tornado. Moved from the storm
 * POC (simStorm.ts). It draws through the sim renderer's render hook (Spec 06, STORM-13):
 *   1. the sim's own scene (town, debris, ground) renders into a texture with depth;
 *   2. the storm volume is baked and raymarched in a storm frame centred on the sim's tornado,
 *      turned so the storm's motion lines up with the tornado's track;
 *   3. a composite lays the storm over the town and shades the town with the storm's shadow.
 * The storm takes the sim's cloud base, its lifecycle, and its condensation-funnel physics.
 */
import * as THREE from "three";
import { FUNNEL_FORM, QUALITY_TIERS, RENDER, STORM_BAKE, STORM_LOOK } from "../../config/render";
import { DUST_LAYER } from "../dust";
import { groundDustTable, groundWindPeak } from "../funnelAir";
import { centralDeficit } from "../../core/wind/pressure";
import { startPoint, startView } from "../cameraFly";
import { outerReach, windAt } from "../../core/wind/windField";
import type { SimSnapshot } from "../../sim/types";
import type { Piece } from "../../core/debris/piece";
import type { RenderPass, SimRenderer } from "../renderer";
import { PGRID, precipGrid, PRESETS, RADAR_SITE, sampleGrid, STORM_MOTION, stormState, type PresetName, type StormState } from "../../core/storm";
import { halfWidth } from "./checker";
import { historyMaps } from "./reproject";
import { BakePacer, BakeWork } from "./bakePacing";
import type { BakeJob } from "./bakePacing";
import { bakeDensityFrag, bakeLightFrag, bakeSkyFrag, COMMON, depthKmFrag, FINE, fullscreenVert, GRID, resolveFrag, volumeFrag } from "./shaders";
import { makeNoiseTexture } from "./noise3d";
import { createTornadoBaker } from "./torBake";
import { TUBE_LEVELS, TUBE_MAX } from "./subvortexTubes";
import { applySkeleton, skeletonUniforms } from "./skeletonUniforms";
import { debrisEcho as binDebris, type DebrisEcho, type RadarMode, type RadarScan } from "../../core/radar";
import { createRadarClient } from "../../sim/radarClient";
import { growthSimple, LCS, type Growth, type SimpleGrowth } from "../../core/storm";
import { stormAt } from "../../core/storm/state";
import { StormClock } from "../../sim/stormClock";
import { StormHeading, stormFrameAngle, worldToStormKm } from "../../sim/stormFrame";
import { RadarSite } from "../../sim/radarSite";
import { addBox, clearRects, coverage, dilate, emptyRects, fillLayer, isEmpty, unionRects } from "./footprint";
import type { GridLayout } from "./footprint";
import { createSimpleClouds, debugKinds, type CloudEnv } from "./simpleClouds";
import { bendAt, isDry, StormFunnel } from "./funnelForm";
import { fillLean } from "./rainLean";
import { createRainDrops } from "./rainDrops";
import { FrameProfile } from "./frameProfile";
import { Turning } from "../turning";

export const stormParams = {
  enabled: true,
  preset: "Classic" as PresetName,
  radar: "Reflectivity" as RadarMode,
  structure: false,
  /** Console switch: draw with the fine grid around the mesocyclone (compare with it off). */
  fine: true,
  volumeScale: QUALITY_TIERS.high.volumeScale as number, // clouds are soft and frame-blended: 35% looks like 50% at ~70% of the cost
  /** Quality tier (Spec 21): march steps as a share of High's, and the bakes every nth frame. */
  marchSteps: QUALITY_TIERS.high.marchSteps as number,
  bakeEvery: QUALITY_TIERS.high.bakeEvery as number,
  /** Set by the storm layer: rebuild everything that lives only in render targets (the bakes,
   *  the clouds) after a lost WebGL context comes back (MOB-13). */
  restore: null as null | (() => void),
  /** "sim": the main sim's funnel (swirl aloft, ambient cloud base). "inflow": near-ground swirl
   *  (corner-flow overshoot) and the wall cloud's base, the LCL of the air feeding the tornado. */
  funnel: "inflow" as "sim" | "inflow",
  /** REND-23: the inflow's dew-point depression (°C), from the Display setting "Inflow humidity". */
  inflowDpd: RENDER.inflowDpd.default as number,
  /** Profiling switches (console only): skip one stage of the storm layer to time it. */
  skip: { precip: false, grids: false, tornado: false, volume: false, hide: false, dens: false, light: false, sky: false },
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
  /** Bake the coarse grids only where the cloud is (Spec 11 v1.5, STORM-17): same picture,
   *  less GPU. Off: every cell, every bake (for comparison). */
  footprint: true,
  /** The share of each coarse grid's cells the last bake rebuilt (console). */
  footprintShare: null as null | { dens: number; light: number; sky: number },
  /** The frame profile (STORM-14, console): `profile.on = true`, then `profile.report()`. With the
   *  storm off it times the plain render ("plain"), the baseline the storm's scene pass adds to. */
  profile: null as FrameProfile | null,
  /** Trace half the cloud layer's pixels a frame, in an alternating checkerboard, and rebuild the
   *  rest from history (Spec 11 v1.6, STORM-18). Off: the full march (for comparison). */
  checker: true,
  /** Rebuild the grids as the cloud moves rather than every frame (Spec 11 v1.6, STORM-19), and the
   *  tornado's as its air does (v2.8, STORM-30). Off: every frame (every tier step). */
  bakePacing: true,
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
  uniform mat4 uViewProjM;
  varying vec2 vUv;
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  /** What lies behind everything the sim drew: sky, or the ground carried on past its edge. */
  vec3 farBg(vec3 rd, vec3 vd, vec3 fog) {
    if (rd.y < 0.0) {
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
      vec3 ground = vec3(0.0276, 0.0322, 0.0116) * uExposure * (0.55 + 0.45 * lt.r);
      float ff = clamp((dist * max(-vd.z, 1e-4) - uFogRange.x) / (uFogRange.y - uFogRange.x), 0.0, 1.0); // by view depth, like the sim
      return mix(ground, fog, ff);
    }
    // sky: the sim's own sky colour at the horizon (so its fogged ground meets it), darker aloft
    float up = max(rd.y, 0.0);
    vec3 bg = mix(fog, vec3(0.14, 0.2, 0.32), pow(up, 0.6)); // exactly the fog at the horizon
    float sd = max(dot(rd, uSunW), 0.0);
    bg += vec3(1.0, 0.85, 0.6) * (pow(sd, 600.0) * 40.0 + pow(sd, 8.0) * 0.3);
    // the low sun lighting the country beyond the storm: a warm band under the base toward the sun
    vec2 rh = normalize(rd.xz + 1e-5), sh = normalize(uSunW.xz + 1e-5);
    bg += vec3(1.0, 0.72, 0.45) * 0.15 * pow(max(dot(rh, sh), 0.0), 3.0) * exp(-up * 14.0);
    return bg;
  }
  /** The cloud in front of what this pixel sees at view depth z (m).
   *  Edge-aware upscaling: the cloud layer is traced at low resolution, each low-res pixel up to
   *  whatever its centre's ray hit. Take it only from the neighbouring low-res pixels that saw
   *  what this pixel sees (by depth): stretched plainly, a debris piece smaller than a low-res
   *  pixel cut a blocky hole in the cloud round itself (stair-stepped halos). */
  vec4 cloudTo(float z) {
    z = min(z, 12000.0); // (ground that far and the sky are both just 'far': told apart, a line crossed the funnel at the horizon)
    if (uDbg > 0.5) return vec4(0.0, 0.0, 0.0, 1.0); // debug: ground only
    vec2 f = vUv * uVolSize - 0.5, b = floor(f), fr = f - b;
    vec4 acc = vec4(0.0), best = vec4(0.0);
    float ws = 0.0, bestE = 1e9;
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 u = (b + o + 0.5) / uVolSize;
      float di = texture(tDepth, u).x;
      float zi = min(di >= 1.0 ? 1e7 : exp2(di * uLogFar) - 1.0, 12000.0);
      float e = abs(zi - z) / max(min(zi, z), 1.0);
      vec2 wb2 = mix(1.0 - fr, fr, o);
      float wgt = wb2.x * wb2.y * exp(-e * 30.0);
      vec4 v = texture(tVol, u);
      acc += v * wgt;
      ws += wgt;
      if (e < bestE) { bestE = e; best = v; }
    }
    if (ws > 1e-4) return acc / ws;
    // None of the four saw it (a gap or a corner between near things): the next ring out, the closest in depth
    // (STORM-31). Without it the clear sky behind the storm showed there as a pale dot.
    for (int j = -1; j < 3; j++) for (int i = -1; i < 3; i++) {
      if (bestE < 0.1) break;
      vec2 u = (b + vec2(float(i), float(j)) + 0.5) / uVolSize;
      float di = texture(tDepth, u).x;
      float zi = min(di >= 1.0 ? 1e7 : exp2(di * uLogFar) - 1.0, 12000.0);
      float e = abs(zi - z) / max(min(zi, z), 1.0);
      if (e < bestE) { bestE = e; best = texture(tVol, u); }
    }
    return best;
  }
  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec4 vp = uInvProj * vec4(ndc, 1.0, 1.0);
    vec3 vd = normalize(vp.xyz / vp.w);
    vec3 rd = normalize(mat3(uCamWorld) * vd);
    float d = texture(tDepth, vUv).x;
    vec3 fog = uFogCol * uExposure;
    // The scene is cleared to nothing (alpha 0), so its alpha is how much of the pixel the sim
    // drew: the rest is what lies behind. (Cleared to the fog colour, everything small in the air
    // wore a pale halo.)
    vec4 drawn = texture(tScene, vUv);
    float cover = d >= 1.0 ? 0.0 : clamp(drawn.a, 0.0, 1.0);
    vec3 col = vec3(0.0);
    if (cover < 0.999) {
      vec4 vol = cloudTo(1e7);
      col = farBg(rd, vd, fog) * vol.a + vol.rgb;
    }
    if (cover > 0.0) {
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
      float shade = 0.55 + 0.45 * lt.r;
      if (uDbg > 1.5) shade = 1.0;
      vec3 bg = drawn.rgb / cover * uExposure * mix(shade, 1.0, ffS);
      if (uRainGround > 0.0) { // wet ground: darker, and level pavement mirrors the sky (Spec 11 v2.13)
        float wet = smoothstep(0.05, 0.3, precipAt(vec2(ps.x, -ps.z))) * uRainGround;
        vec3 nn = normalize(cross(dFdx(pw), dFdy(pw)));
        float upf = smoothstep(0.93, 0.99, abs(nn.y)) * (1.0 - smoothstep(900.0, 2200.0, w));
        float mxc = max(bg.r, max(bg.g, bg.b)), mnc = min(bg.r, min(bg.g, bg.b));
        float paved = 1.0 - smoothstep(0.12, 0.3, (mxc - mnc) / max(mxc, 1e-4));
        bg *= 1.0 - wet * mix(0.12, 0.42, upf);
        if (wet * upf * paved > 0.0) {
          // the sky the wet pavement mirrors: the cloud picture, where the mirrored ray lands on screen
          float rip = texture(tNoise, vec3(pw.x / 3.1, uTime * 0.4, pw.z / 3.1)).g - 0.5;
          vec3 rr = normalize(vec3(rd.x + rip * 0.05, abs(rd.y) + 0.004 + abs(rip) * 0.10, rd.z));
          vec4 rc = uViewProjM * vec4(uCamWorld[3].xyz + rr * 5000.0, 1.0);
          vec2 ru = clamp(rc.xy / rc.w * 0.5 + 0.5, vec2(0.02), vec2(0.98));
          vec4 rv = texture(tVol, ru);
          vec3 ref = rv.rgb + farBg(rr, vd, fog) * rv.a;
          float fres = 0.03 + 0.97 * pow(1.0 - clamp(-rd.y, 0.0, 1.0), 5.0);
          bg += ref * fres * wet * upf * paved * 0.75;
        }
      }
      vec4 vol = cloudTo(w);
      col = mix(col, bg * vol.a + vol.rgb, cover);
    }
    col = aces(col * 0.85);
    col = pow(col, vec3(1.0 / 2.2));
    col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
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
  /** Spawn the sim's tornado (the life cycle reaching its tornado stage), from the start. */
  spawnTornado(): void;
  /** The sim's chosen speed (× real time; 0: paused), which the waiting storm moves at (STORM-35). Absent: it stands still. */
  speed?(): number;
}
let host: StormHost;

/** A camera pose, world metres. */
export interface Pose {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
}
/** A finished radar scan, for the scope (Spec 20). */
export interface RadarFrame {
  px: Uint8ClampedArray;
  scan: RadarScan;
  /** The camera, storm frame (km) and its view direction (rad from the storm frame's north). */
  cam: { x: number; y: number; yaw: number };
  /** The storm's stage and a one-line summary of the scan (the scope's tooltip). */
  stage: string;
  detail: string;
}
/** The storm panel's way in (src/ui/stormPanel.ts): the storm's settings and clock, and what the
 *  storm reports each frame. */
export interface StormControl {
  readonly params: typeof stormParams;
  /** Jump the storm clock (minutes) and rebuild the clouds at that time. */
  seek(min: number): void;
  /** Rebuild the clouds at the storm's current time (a new storm type, back to the mature storm). */
  rebuild(): void;
  /** Called each frame the storm draws, with its growth. */
  onFrame: ((g: Growth) => void) | null;
  /** Called when a radar scan is ready. */
  onRadar: ((f: RadarFrame) => void) | null;
  /** The sim's opening view (REND-17), once the storm has drawn a frame. */
  startPose(): Pose | null;
  /** The sim's tornado is on the ground: spawned and its lifetime not over (INST-20). */
  tornadoOnGround(): boolean;
}
/** The scope's size (px). */
export const RADAR_PX = 300;

let rebuildRequested = false;
let startSpawn: { x: number; z: number; dx: number; dz: number } | null = null;
let curBase = 1200;
let onGround = false; // from the last snapshot the storm drew
const control: StormControl = {
  params: stormParams,
  seek(min) {
    stormParams.lifecycle.seek(min, () => host.spawnTornado());
    rebuildRequested = true;
  },
  rebuild() {
    rebuildRequested = true;
  },
  onFrame: null,
  onRadar: null,
  tornadoOnGround: () => onGround,
  startPose() {
    if (!startSpawn) return null;
    const [spawn, dir] = [{ x: startSpawn.x, z: startSpawn.z }, { x: startSpawn.dx, z: startSpawn.dz }];
    const v = startView(startPoint(spawn, dir), spawn, dir, curBase);
    return { position: v.camera, target: v.target };
  },
};

/** Draw the storm through the sim renderer's render hook (STORM-13). With the storm off the frame
 *  is the plain render, with the sim's own clouds shown. */
export function installStorm(h: StormHost): StormControl {
  host = h;
  let layer: ReturnType<typeof createLayer> | null = null;
  h.view.setRenderHook(({ renderer, scene, camera, snapshot, render }) => {
    const prof = (stormParams.profile ??= new FrameProfile((renderer.getContext?.() as WebGL2RenderingContext | undefined) ?? null));
    if (!stormParams.enabled) {
      hideSimClouds(scene, false);
      prof.beginFrame();
      prof.mark("plain");
      prof.gpu("plain", () => render(scene, camera));
      prof.endFrame();
      return;
    }
    layer ??= createLayer(renderer, render);
    layer.render(scene, camera, snapshot);
  }, () => stormParams.enabled);
  return control;
}

/**
 * Ground apron: the sim's ground is a 12 km square. Past it, the same material (same farm
 * texture, colour and lighting, fogged by three.js the same way) carries on as a ring out to
 * APRON_HALF, drawn only in the storm pass, so there is no seam where the sim's ground ends.
 */
const APRON_HALF = 120_000; // m
const APRON_FAR = 150_000; // m: camera far plane during the storm pass, to reach the apron's edge
let apron: THREE.Mesh | null | undefined;
function groundApron(scene: THREE.Scene): THREE.Mesh | null {
  // (A generated town's ground goes as far: Spec 06, REND-50.)
  if (scene.userData.wideGround) return null;
  if (apron !== undefined) return apron;
  let ground: THREE.Mesh | null = null;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (ground || !m.isMesh || m.userData.wide || !(m.material instanceof THREE.MeshLambertMaterial) || !m.material.map) return;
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

/** The sim's own flat cloud deck, wall-cloud disk, funnel mesh and dust tracers: replaced by the
 *  volume (its debris cloud draws the lofted dust). Other points, the flying leaves, stay (Spec 15,
 *  TREE-17). The sim resets the funnel's and the dust's visibility every frame, so they only need
 *  hiding. */
export function hideSimClouds(scene: THREE.Object3D, hide: boolean, deckOnly = false): void {
  scene.traverse((o) => {
    if (o.name === DUST_LAYER) {
      if (hide && !deckOnly) o.visible = false;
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

  // STORM-36: how far the rain leans with the wind, round the storm
  const LN = STORM_LOOK.leanMap.n, leanHalf = new Uint16Array(LN * LN * 2);
  const leanTex = new THREE.DataTexture(leanHalf, LN, LN, THREE.RGFormat, THREE.HalfFloatType);
  leanTex.minFilter = leanTex.magFilter = THREE.LinearFilter;
  let leanAt = -1;
  const rainDrops = createRainDrops();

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
  let skyHalf = 0; // the sky layers baked this frame: even (0) or odd (1)

  const sunS = new THREE.Vector3();
  const U = {
    uUseFine: { value: 1 },
    uTime: { value: 0 },
    uSun: { value: sunS },
    tLean: { value: leanTex },
    uBaseH: { value: 1.3 },
    uRainAnvil: { value: 0 },
    uStriation: { value: 0.2 },
    uTowerScale: { value: 1 },
    uMesoAng: { value: 0 },
    uMesoV: { value: 28 },
    uTorVm: { value: 0 },
    uTorRk: { value: 0.3 },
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
    uFunR: { value: new Float32Array(24) },
    uForm: { value: new THREE.Vector4() },
    uFunZ: { value: new THREE.Vector3() }, // the profile's lowest tip, top and condensation level (km)
    uTorGrid: { value: new THREE.Vector4(0, 0, 1, 1) },
    // the suction vortices' tubes and whirls (REND-20; subvortexTubes.ts)
    uSubN: { value: 0 },
    uSubRc: { value: 0 },
    uSubTwist: { value: 0 },
    uSub: { value: Array.from({ length: TUBE_MAX }, () => new THREE.Vector4()) },
    uSubR4: { value: Array.from({ length: (TUBE_MAX * TUBE_LEVELS) / 4 }, () => new THREE.Vector4()) },
    uSubE4: { value: Array.from({ length: TUBE_LEVELS / 4 }, () => new THREE.Vector4(1, 1, 1, 1)) },
    // the ground dust layer (REND-31; funnelAir.ts groundDustTable)
    uGDust: { value: Array.from({ length: (RENDER.groundDust.radii * RENDER.groundDust.bearings) / 4 }, () => new THREE.Vector4()) },
    uGDustK: { value: new THREE.Vector2() },
  };
  const groundWind = new Float32Array(RENDER.groundDust.radii * RENDER.groundDust.bearings);
  const funnel = new StormFunnel();
  const torBaker = createTornadoBaker(renderer, renderOrig, U, TOR);

  const bakeDensMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeDensityFrag, depthTest: false, depthWrite: false, uniforms: { ...U, uLayerV: { value: 0 }, uFine: { value: 0 } } });
  const bakeLightMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeLightFrag, depthTest: false, depthWrite: false, uniforms: { ...U, uLayerV: { value: 0 }, uFine: { value: 0 } } });
  const bakeSkyMat = new THREE.ShaderMaterial({ vertexShader: fullscreenVert, fragmentShader: bakeSkyFrag, depthTest: false, depthWrite: false, uniforms: { ...U, tSkyPrev: { value: null }, uLayerV: { value: 0 }, uSkySeed: { value: 0 }, uSkyBlend: { value: 1 }, uPrevRect: { value: new THREE.Vector4(-1, -1, 1e9, 1e9) } } });
  const bakeMesh = new THREE.Mesh(quad, bakeDensMat);
  const bakeScene = new THREE.Scene();
  bakeScene.add(bakeMesh);
  let bakeCursor = 0;
  let densHalf = 0; // which interleaved half of the coarse density layers this frame rebuilds
  let bakeStill = 0; // frames the storm has been unchanged (the bakes then stop)
  let bakeKey = "";
  let fineHalf = 0;
  // Where the coarse grids hold anything (Spec 11 v1.5, STORM-17): per layer, the cells each
  // bake rebuilds this frame (footprint.ts).
  const GL: GridLayout = { e0: GRID.e0, n0: GRID.n0, we: GRID.e1 - GRID.e0, wn: GRID.n1 - GRID.n0, nx: GRID.nx, ny: GRID.ny };
  const GLS: GridLayout = { ...GL, nx: GRID.nx / 2, ny: GRID.ny / 2 };
  const LAYER_H = Float64Array.from({ length: GRID.nh }, (_, l) => GRID.htop * ((l + 0.5) / GRID.nh) ** 2);
  const layerH = (l: number): number => LAYER_H[l]!;
  const fineH = (l: number): number => (FINE.htop * (l + 0.5)) / FINE.nh;
  const densCur = emptyRects(GRID.nh); // cloud and rain now
  const densLast = emptyRects(GRID.nh); // what each density layer holds (its last rebuild's rectangle)
  const densDo = emptyRects(GRID.nh);
  const lightCur = emptyRects(GRID.nh);
  const skyCur = emptyRects(GRID.nh);
  const skyLast = emptyRects(GRID.nh); // the cells each skylight layer last blended (the others are stale)
  for (let l = 0; l < GRID.nh; l++) {
    fillLayer(densLast, l, GL);
    fillLayer(skyLast, l, GLS);
  }
  let rectsOn = false;
  /** The rain field's extent (storm-frame km: e0, n0, e1, n1) as last uploaded; null: no rain. */
  let precipBox: [number, number, number, number] | null = null;
  const precipExtent = (): [number, number, number, number] | null => {
    let i0 = PGRID.n, i1 = -1, j0 = PGRID.n, j1 = -1;
    for (let j = 0; j < PGRID.n; j++)
      for (let i = 0; i < PGRID.n; i++)
        if (pGrid[j * PGRID.n + i]! > 0) {
          if (i < i0) i0 = i;
          if (i > i1) i1 = i;
          if (j < j0) j0 = j;
          if (j > j1) j1 = j;
        }
    if (i1 < 0) return null;
    const c = PGRID.size / PGRID.n;
    // (one cell more each way: the texture is read with linear filtering)
    return [PGRID.x0 + (i0 - 1) * c, PGRID.y0 + (j0 - 1) * c, PGRID.x0 + (i1 + 2) * c, PGRID.y0 + (j1 + 2) * c];
  };
  /** This frame's rectangles: the parcels as drawn, the rain as uploaded, the tornado. */
  const computeRects = (torE: number, torN: number, torRKm: number, cbKm: number): void => {
    clearRects(densCur);
    clouds.footprint(densCur, GL, GRID.nh, layerH, (0.5 * GL.we) / GL.nx); // the coarse splat's uTexel
    if (precipBox) {
      const [a, b, c, d] = precipBox;
      const base = U.uBaseH.value as number, ra = U.uRainAnvil.value as number;
      const tilt = U.uTiltV.value as THREE.Vector2;
      for (let l = 0; l < GRID.nh; l++) {
        const h = layerH(l);
        // curtains below the base: slanted (0.5, 0.25)·h and warped by up to ±2.1 km (bakeDensityFrag)
        if (h < base + 1.0) addBox(densCur, l, GL, a + 0.5 * h - 2.3, b + 0.25 * h - 2.3, c + 0.5 * h + 2.3, d + 0.25 * h + 2.3);
        // an LP's shafts aloft fall through clear air, leaning with the updraft (elsewhere aloft,
        // rain is only where there is cloud: inside the parcels' rectangles already)
        if (ra > 0 && h > base - 0.1 && h < 8 + 3 * ra) {
          const sx = tilt.x * Math.max(h - base, 0) * 0.5, sy = tilt.y * Math.max(h - base, 0) * 0.5;
          addBox(densCur, l, GL, a + sx - 0.1, b + sy - 0.1, c + sx + 0.1, d + sy + 0.1);
        }
      }
    }
    // The light grids: read near cloud and rain (one cell of interpolation, 0.45 km toward the sun,
    // ~0.4 km of cloud motion before a layer's next refresh), the skylight 0.6 km above the point.
    dilate(densCur, GL, GRID.nh, layerH, lightCur, GL, GRID.nh, layerH, 1.5, 1.3, 1.3);
    dilate(densCur, GL, GRID.nh, layerH, skyCur, GLS, GRID.nh, layerH, 2.0, 0.6, 1.4);
    // ...and wherever the fine grid's cloud, the tornado's funnel and dust, or lofted debris are,
    // and the sunlight on the ground and the town everywhere (the composite's cloud shadows).
    const fe = FINE.e0, fn = FINE.n0, fs = FINE.size;
    const tr = 4 * torRKm + 1.5;
    for (let l = 0; l < GRID.nh; l++) {
      const h = layerH(l);
      if (h <= FINE.htop + 1.5) {
        addBox(lightCur, l, GL, fe - 1.5, fn - 1.5, fe + fs + 1.5, fn + fs + 1.5);
        addBox(skyCur, l, GLS, fe - 2, fn - 2, fe + fs + 2, fn + fs + 2);
      }
      if (h <= cbKm + 1.0) {
        addBox(lightCur, l, GL, torE - tr, torN - tr, torE + tr, torN + tr);
        addBox(skyCur, l, GLS, torE - tr, torN - tr, torE + tr, torN + tr);
      }
      if (h <= 0.3) fillLayer(lightCur, l, GL);
    }
    rectsOn = true;
  };
  /** Clip the next renders into rt to a layer's rectangle (false: nothing to do there). */
  const clipTo = (rt: THREE.WebGL3DRenderTarget, r: Int32Array, l: number): boolean => {
    if (isEmpty(r, l)) return false;
    const k = 4 * l;
    rt.scissor.set(r[k]!, r[k + 1]!, r[k + 2]! - r[k]! + 1, r[k + 3]! - r[k + 1]! + 1);
    rt.scissorTest = true;
    return true;
  };

  /** A rebuild's layers, in order (STORM-19: some of them each frame). Everything they read from the parcels, the rain and the
   *  rectangles must stay as it is until the last one is done. */
  const bakeJobs = (eighths: number): BakeJob[] => {
    const jobs: BakeJob[] = [];
    const { cost } = STORM_BAKE;
    /** A layer's cells: its rectangle's, or all of the target's. */
    const cells = (rt: THREE.WebGL3DRenderTarget, r: Int32Array | null, l: number): number =>
      !r ? rt.width * rt.height : isEmpty(r, l) ? 0 : (r[4 * l + 2]! - r[4 * l]! + 1) * (r[4 * l + 3]! - r[4 * l + 1]! + 1);
    // the parcels, for the density: only its bake reads them
    for (let l = 0; l < GRID.nh; l++) jobs.push({ cost: cost.parcels, run: () => clouds.splat(renderer, renderOrig, parcelRT, [GRID.e0, GRID.n0, GRID.e1 - GRID.e0, GRID.n1 - GRID.n0], layerH, l) });
    if (stormParams.fine) for (let l = 0; l < FINE.nh; l++) jobs.push({ cost: cost.parcels, run: () => clouds.splat(renderer, renderOrig, parcelFineRT, [FINE.e0, FINE.n0, FINE.size, FINE.size], fineH, l) });
    const passes = [
      [bakeDensMat, densRT, 0, GRID.nh],
      [bakeDensMat, densFineRT, 1, FINE.nh],
      [bakeLightMat, lightRT, 0, GRID.nh],
      [bakeLightMat, lightFineRT, 1, FINE.nh],
    ] as const;
    // A still storm (paused, nothing changed) gives the same grids every frame: once they have all
    // been rebuilt since the last change (16 frames covers every layer of every pass), stop
    // rebuilding them. Paused, the bakes cost most of the frame for nothing (~26 fps vs ~78).
    const key = `${stormParams.preset}|${stormParams.fine}|${stormParams.debugV.join(",")}|${debugKinds.mask}|${stormParams.densFull}|${stormParams.lightEighths}|${stormParams.marchSteps}|${stormParams.footprint}`;
    bakeStill = clock.stormDt > 0 || skyReset || needWarm || key !== bakeKey || eighths > 1 ? 0 : bakeStill + 1;
    bakeKey = key;
    for (const [mat, rt, fine, nh] of bakeStill > 16 ? [] : passes) {
      if (mat === bakeDensMat ? stormParams.skip.dens : stormParams.skip.light) continue;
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
      // (STORM-17) the coarse grids: only the layer's rectangle; density: with the last one too,
      // so cloud that has moved off is cleared, exactly as a whole rebuild leaves it
      const clip = !fine && rectsOn && stormParams.footprint && eighths === 1;
      for (let k = 0; k < count; k++) {
        const layer = parcels && isDens && !fine && !stormParams.densFull
          ? 2 * k + densHalf
          : fine ? (start + k) % nh : (start + (k % per) * 8 + Math.floor(k / per)) % nh;
        let r: Int32Array | null = null;
        if (clip) {
          r = lightCur;
          if (isDens) {
            unionRects(densCur.subarray(4 * layer, 4 * layer + 4), densLast.subarray(4 * layer, 4 * layer + 4), densDo.subarray(4 * layer, 4 * layer + 4));
            densLast.set(densCur.subarray(4 * layer, 4 * layer + 4), 4 * layer);
            r = densDo;
          }
          if (isEmpty(r, layer)) continue;
        } else if (isDens && !fine) fillLayer(densLast, layer, GL);
        jobs.push({
          cost: cost.layer + cells(rt, r, layer) * (isDens ? cost.density : cost.light),
          run() {
            if (r) clipTo(rt, r, layer);
            else rt.scissorTest = false;
            bakeMesh.material = mat;
            mat.uniforms.uFine!.value = fine;
            mat.uniforms.uLayerV!.value = (layer + 0.5) / nh;
            renderer.setRenderTarget(rt, layer);
            renderOrig(bakeScene, fsCam);
            rt.scissorTest = false;
          },
        });
      }
    }
    bakeCursor = (bakeCursor + eighths) % 8;
    fineHalf = 1 - fineHalf;
    densHalf = 1 - densHalf;
    // When the storm isn't moving (paused), stop re-randomising once settled: each new pattern
    // blended in made the sky lighting shimmer, layer by layer, on a still storm.
    skyStill = clock.stormDt > 0 || skyReset ? 0 : skyStill + 1;
    // (paused: a true running mean over 64 updates, each weighted 1/n, so the per-voxel noise
    // averages out; stopped after 24 frames of a 25 % blend it was left as a lattice of dots, one per
    // ~1 km cell, across the sunlit tower and anvil from afar)
    if (skyStill < 128 && !stormParams.skip.sky) {
      // skylight: the half-resolution grid, a new random pattern each time, averaged into the last
      // ones (15% new): no blotches, and smooth as the storm moves. Half its layers a frame (even,
      // then odd) into the back buffer, swapped every second frame once both halves are in, so the
      // grid shown is always one whole update: ~10 → ~5 ms of GPU at the reference size (STORM-14).
      // Each layer still averages the same ~12 updates, over twice the frames (~0.4 s at 60 fps):
      // the skylight under a storm changes over minutes.
      const full = skyReset || eighths > 1;
      const su = bakeSkyMat.uniforms;
      const [from, to] = [skyA, skyB];
      const seed = (frame % 97) * 1.37; // a new pattern each rebuild (deterministic)
      const blend = skyReset ? 1 : skyStill > 0 ? 1 / (Math.floor(skyStill / 2) + 3) : 0.15;
      skyReset = false;
      const clip = !full && rectsOn && stormParams.footprint;
      for (let l = full ? 0 : skyHalf; l < to.depth; l += full ? 1 : 2) {
        const prev = new THREE.Vector4(-1, -1, 1e9, 1e9);
        if (clip) {
          // cells new to the rectangle have no recent value to blend with: they start afresh
          prev.set(skyLast[4 * l]!, skyLast[4 * l + 1]!, skyLast[4 * l + 2]!, skyLast[4 * l + 3]!);
          skyLast.set(skyCur.subarray(4 * l, 4 * l + 4), 4 * l);
          if (isEmpty(skyCur, l)) continue;
        } else fillLayer(skyLast, l, GLS);
        jobs.push({
          cost: cost.layer + cells(to, clip ? skyCur : null, l) * cost.sky,
          run() {
            if (clip) clipTo(to, skyCur, l);
            else to.scissorTest = false;
            bakeMesh.material = bakeSkyMat;
            su.tSkyPrev!.value = from.texture;
            su.uSkySeed!.value = seed;
            su.uSkyBlend!.value = blend;
            (su.uPrevRect!.value as THREE.Vector4).copy(prev);
            su.uLayerV!.value = (l + 0.5) / to.depth;
            renderer.setRenderTarget(to, l);
            renderOrig(bakeScene, fsCam);
            to.scissorTest = false;
          },
        });
      }
      if (full || skyHalf === 1) {
        // (shown once its last layer is in)
        jobs.push({ cost: 0, run: () => void (U.tSky.value = to.texture) });
        [skyA, skyB] = [skyB, skyA];
        skyHalf = 0;
      } else skyHalf = 1;
    }
    return jobs;
  };

  // Screen targets.
  let sceneRT: THREE.WebGLRenderTarget;
  let volRT: THREE.WebGLRenderTarget;
  let volPrev: THREE.WebGLRenderTarget;
  let volHalf: THREE.WebGLRenderTarget; // the checkerboard march's half-width target (STORM-18)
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
    volHalf?.dispose();
    volHalf = new THREE.WebGLRenderTarget(halfWidth(w), h, { ...o, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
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
      uPrevViewProjG: { value: new THREE.Matrix4() },
      uHistW: { value: 0 },
      tDepPrev: { value: null },
      uDepPrevOn: { value: 0 },
      uDbgV: { value: new THREE.Vector4(1, 1, 0, 0) },
      uCheck: { value: new THREE.Vector4(0, 0, 1, 1) },
    },
  });
  // The checkerboard's resolve (STORM-18): shares the march's camera, depth and reprojection.
  const resMat = new THREE.ShaderMaterial({
    vertexShader: fullscreenVert,
    fragmentShader: resolveFrag,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tHalf: { value: null },
      tHist: volMat.uniforms.tHist!,
      tDepth: volMat.uniforms.tDepth!,
      uCheck: volMat.uniforms.uCheck!,
      uInvProj: volMat.uniforms.uInvProj!,
      uCamWorld: volMat.uniforms.uCamWorld!,
      uCamPos: volMat.uniforms.uCamPos!,
      uLogFar: volMat.uniforms.uLogFar!,
      uPrevViewProj: volMat.uniforms.uPrevViewProj!,
      uPrevViewProjG: volMat.uniforms.uPrevViewProjG!,
      tDepPrev: volMat.uniforms.tDepPrev!,
      uHistOn: { value: 0 },
    },
  });
  const resScene = new THREE.Scene();
  resScene.add(new THREE.Mesh(quad, resMat));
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
      uViewProjM: { value: new THREE.Matrix4() },
      uDbg: { value: 0 },
      uVolSize: { value: new THREE.Vector2(1, 1) },
    },
  });
  const volScene = new THREE.Scene();
  volScene.add(new THREE.Mesh(quad, volMat));
  const compScene = new THREE.Scene();
  compScene.add(new THREE.Mesh(quad, compMat));


  // Storm frame: origin O (world m) and heading φ, from the sim's tornado.
  const stormHeading = new StormHeading();
  // how far the funnel and the updraft's bands have turned (Spec 06 REND-70)
  const funnelTurn = new Turning();
  const mesoTurn = new Turning();
  // The radar stands on the ground: put down once, ~50 km SW of the storm (model.ts RADAR_SITE), it
  // stays there (world metres) while the storm moves past and turns with its track; it was carried
  // along at a fixed offset in the storm's frame.
  const radarSite = new RadarSite();
  // The sim's lofted debris for the radar (its debris signature): src/core/radar/debris.ts
  const DEB: DebrisEcho = { grid: new Float32Array(120 * 120), x0: 0, y0: 0, size: 12, n: 120 };
  const debP = new THREE.Vector3();
  const toStormKm = (x: number, y: number, z: number): [number, number] => {
    debP.set(x, y, z).applyMatrix4(w2s); // km, storm frame (e, h, -n)
    return [debP.x, -debP.z];
  };
  const debrisEcho = (site: [number, number], st: StormState): DebrisEcho | undefined => binDebris(host.debris(), toStormKm, site, st.torPos, DEB);
  // the scan runs in a worker (Spec 20, RADAR-11); the scope is drawn when it comes back
  const radar = createRadarClient();
  let radarCam = { x: 0, y: 0, yaw: 0 };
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
  let gridEpoch = 0; // bumped by a rebuild: grids the worker computed before it are dropped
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
  /** Whether this frame bakes the storm's grids (every frame at High; Spec 21 tiers skip some). */
  const pacer = new BakePacer();
  const work = new BakeWork(); // the rebuild under way: some layers each frame (STORM-19)
  let bakeThis = true; // whether one begins: set once a frame, after the parcels step
  let bakeDt = 0; // the storm time the rebuilds are paced by (s a frame)
  const bakeNow = (): boolean => frame === 0 || (!stormParams.skip.grids && bakeThis);
  let needWarm = true; // the parcel clouds must be (re)built up to the storm's time
  stormParams.restore = () => {
    frame = 0; // full bakes on the next frame
    work.drop();
    torBaker.reset();
    needWarm = true;
    skyReset = true;
  };
  const spawnTornado = (): void => host.spawnTornado();
  /** The storm clock's frame (src/sim/stormClock.ts). */
  const lcStep = (snap: SimSnapshot): Growth => {
    const now = performance.now();
    const dtR = (now - lcLastReal) / 1000;
    lcLastReal = now;
    clock.idleRate = host.speed?.() ?? 0; // STORM-35
    return clock.step(snap.time, snap.lifetime, dtR, spawnTornado, snap.storm?.life);
  };

  /** The storm's structure at growth g: the preset scaled by how far the storm has grown (or decayed). */
  const buildState = (g: Growth, life: number, preset: (typeof PRESETS)[PresetName], baseH: number, torPosKm?: [number, number]) => {
      // Phase 9: the storm at this point of its life, from src/core/storm (Spec 11)
      const rMaxM = host.params().rMax;
      const r = stormAt(g, life, preset, baseH, rMaxM, torPosKm);
      U.uRfd.value = ((g as Partial<SimpleGrowth>).rfd ?? 0) * (1 - g.decay);
      r.st.drawn = true; // RADAR-16
      return r;
  };
  /** How far (km) the wall cloud hangs below the base (see wallGrow below). */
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
  /** The sim's tornado offset in the storm frame this frame (km; Spec 11 v2.0), for the rebuild. */
  let curTorPosKm: [number, number] | undefined;
  /** The drawn tornado, for the clouds round it. */
  let curTor: CloudEnv["tor"];
  /** Rebuild the parcel storm up to minute `min`: its last 40 storm minutes at 6 s steps. */
  const warm = (min: number, torMin: number, baseH: number, torLife: number | null): void => {
    clouds.reset(1);
    // from 40 storm minutes before (before the start, the start's state: the cumulus already there)
    for (let t = min - 40; t < min; t += 0.1) {
      const gt = growthSimple(t, torMin, torLife);
      const { pm, st } = buildState(gt, gt.life, PRESETS[stormParams.preset], baseH, gt.life >= 0.22 ? curTorPosKm : undefined);
      clouds.step(6, { g: gt, st, baseH, wallLower: STORM_LOOK.wallHang * wallLowerOf(st, gt), flank: pm.flank, precip: pGrid, slot: pSlot, tor: curTor });
    }
  };

  /** The simple renderer's frame: step the parcels, then draw them in the sim's own pass. */
  /** Advance the parcel storm this frame (or rebuild it after a jump in time). */
  const stepParcels = (snap: SimSnapshot, g: Growth, st: StormState, flank: number): CloudEnv => {
    const T = snap.tornado;
    curTor = { x: st.torPos[0], y: st.torPos[1], rk: Math.min(0.6, Math.max(T.rMax, 1) / 1000), v: T.vMax };
    const baseH = st.preset.baseH;
    const E: CloudEnv = { g: g as SimpleGrowth, st, baseH, wallLower: STORM_LOOK.wallHang * wallLowerOf(st, g), flank, precip: pGrid, slot: pSlot, tor: curTor };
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
      const prof = stormParams.profile!;
      prof.beginFrame();
      prof.mark("state");
      ensureTargets();
      const tor = snap.tornado;
      curBase = snap.cloudBase;
      onGround = snap.time > 0 && (snap.lifetime <= 0 || snap.time < snap.lifetime);
      if (!startSpawn || snap.time === 0) {
        // (as the sim's first frame placed its camera: the spawn point and the track's direction)
        const sp0 = Math.hypot(tor.velocity.x, tor.velocity.z);
        startSpawn = { x: tor.center.x, z: tor.center.z, dx: sp0 > 1e-9 ? tor.velocity.x / sp0 : 1, dz: sp0 > 1e-9 ? tor.velocity.z / sp0 : 0 };
      }
      const preset = PRESETS[stormParams.preset];
      // Lifecycle: the storm clock (the sim's tornado time drives the mature storm)
      // a jump in the storm's time or a new storm (the panel): rebuild the clouds, and the echo at
      // the new time before they are
      if (rebuildRequested) {
        rebuildRequested = false;
        needWarm = true;
        radarAt = -1e9;
        gridEpoch++;
      }
      const g = lcStep(snap);
      control.onFrame?.(g);
      const life = stormParams.lifeOverride ?? g.life; // debug: force a life stage
      // the base from the sim's setting: its snapshot keeps the old value until the sim steps (before
      // the life cycle spawns the tornado it doesn't), and the storm was built on a 400 m base
      const cbSet = host.params().cloudBase;
      const ss = snap.storm;
      let heading: number;
      let O: THREE.Vector3;
      let torPosKm: [number, number] | undefined;
      let formO: THREE.Vector3 | null = null;
      if (ss) {
        // Spec 11 v2.0: the sim's storm steers the tornado. Its frame turns its motion onto
        // STORM_MOTION; its origin is the sim's mesocyclone; the tornado is the sim's offset.
        heading = stormFrameAngle(ss.vel);
        // In the full life cycle the storm moves all its life: before (and after) the tornado it
        // is where its steady motion puts it at the storm clock's time.
        const lc = stormParams.lifecycle;
        const extraS = lc.on ? lc.min * 60 - (LCS.torStart * 60 + snap.time) : 0;
        const along = lc.on && lc.phase === "running" ? 0 : extraS;
        O = new THREE.Vector3(ss.meso.x + ss.vel.x * along, 0, ss.meso.z + ss.vel.z * along);
        torPosKm = worldToStormKm(ss.offset.x, ss.offset.z, heading);
        curTorPosKm = torPosKm;
        // the radar is put down from the storm at tornadogenesis (~50 km away then)
        formO = new THREE.Vector3(ss.meso.x - ss.vel.x * snap.time, 0, ss.meso.z - ss.vel.z * snap.time);
      } else {
        // Heading: taken from the tornado's track as it starts, then held (src/sim/stormFrame.ts)
        heading = stormHeading.update(tor.velocity, host.params().heading, snap.time);
        O = new THREE.Vector3();
      }
      const { pm, st } = buildState(g, life, preset, cbSet / 1000, torPosKm);
      rot.makeRotationY(heading);
      if (!ss) {
        // Origin: the tornado sits at the storm-frame tornado position (torPos).
        const tS = new THREE.Vector3(st.torPos[0] * 1000, 0, -st.torPos[1] * 1000).applyMatrix4(tmp.copy(rot).invert());
        O.set(tor.center.x - tS.x, 0, tor.center.z - tS.z);
      }
      w2s.makeScale(0.001, 0.001, 0.001).multiply(rot).multiply(tmp.makeTranslation(-O.x, 0, -O.z));
      s2w.copy(w2s).invert();
      if (formO) {
        const f2w = new THREE.Matrix4().makeScale(0.001, 0.001, 0.001).multiply(rot).multiply(tmp.makeTranslation(-formO.x, 0, -formO.z)).invert();
        radarSite.place((e, n) => {
          const v = new THREE.Vector3(e, 0, -n).applyMatrix4(f2w);
          return { x: v.x, z: v.z };
        });
      } else if (stormHeading.set)
        radarSite.place((e, n) => {
          const v = new THREE.Vector3(e, 0, -n).applyMatrix4(s2w);
          return { x: v.x, z: v.z };
        });
      sunS.copy(sunW).applyMatrix4(rot).normalize();

      // Storm uniforms.
      U.uTime.value = clock.animT;
      U.uUseFine.value = stormParams.fine ? 1 : 0;
      U.uBaseH.value = st.preset.baseH;
      U.uRainAnvil.value = preset.ffcTall;
      U.uStriation.value = pm.striation;
      U.uTowerScale.value = pm.towerScale;
      // The wall cloud hangs at the inflow's condensation level: rain-cooled, moister air whose
      // LCL is ~125 m lower per °C less dew-point depression, typically 2-3 °C → ~45 % of the base
      // height, at most 500 m (500 m under the 1.2 km base): 0.5·wallGrow km below it.
      const wallGrow = st.wallGrow * Math.min(1, 0.9 * st.preset.baseH) * (1 - Math.min(1, g.decay * 2)); // gone in decay
      U.uMesoAng.value = mesoTurn.to(clock.animT, (st.mesoV * g.mesoK) / 1500);
      U.uMesoV.value = st.mesoV * g.mesoK;
      U.uTorVm.value = tor.vMax;
      U.uTorRk.value = Math.max(tor.rMax, 1) / 1000;
      U.uTop.value = g.towerTop;
      U.uRainGround.value = g.rainGround;
      U.uDecay.value = g.decay;
      applySkeleton(U, st.sk);

      // Tornado: the sim's condensation-funnel physics sets the radius at each height.
      const cb = snap.cloudBase;
      const R = Math.max(tor.rMax, 1);
      // Condensation: Δp(r) ≥ ρ·g·(H − z). The sim takes Δp from the swirl aloft and H as the
      // ambient cloud base. "inflow" takes the swirl near the ground (the wind model's overshoot,
      // which is what makes the ground winds) and H as the wall cloud's base: the inflow feeding
      // the tornado is moist, rain-cooled air that condenses lower, which is why wall clouds hang low.
      // (REND-23, REND-28, REND-71 to REND-73: funnelForm.ts)
      const wallBase = cb - 500 * wallGrow; // m, as the wall cloud hangs
      const [wcx, wcy, wcr] = st.sk.wall;
      const fun = funnel.update({
        tor,
        time: snap.time,
        base: cb,
        wallBase,
        // never past the wall cloud's edge: a wide tornado's funnel stuck out of its side as a bright ragged mass
        room: (wcr - Math.hypot(st.torPos[0] - wcx, st.torPos[1] - wcy) - 0.15) * 1000,
        dpd: stormParams.inflowDpd,
        dry: isDry(st.preset.inflow),
        heading,
        // in the life cycle the funnel shows only while the tornado stage runs
        show: !stormParams.lifecycle.on || clock.phase === "running",
        groundWind: groundWindPeak(tor, snap.terrain),
        inflow: stormParams.funnel === "inflow",
      });
      const { on, tubes, unsettled } = fun;
      TOR.uFunR.value.set(fun.profile);
      TOR.uFunZ.value.set(fun.z0 / 1000, fun.z1 / 1000, fun.top / 1000);
      TOR.uTorA.value.set(st.torPos[0], st.torPos[1], cb / 1000, FUNNEL_FORM.bend * bendAt(snap.time, snap.lifetime));
      (stormParams as unknown as { torPos: number[] }).torPos = [st.torPos[0], st.torPos[1]]; // (console debugging)
      // while it forms its air is patchy, and its top leans toward the wall cloud's middle
      const lean = FUNNEL_FORM.lean + FUNNEL_FORM.leanForming * unsettled;
      const [lx, ly] = [wcx - st.torPos[0], wcy - st.torPos[1]];
      const ll = Math.max(Math.hypot(lx, ly), 1e-3);
      TOR.uForm.value.set(FUNNEL_FORM.patch + FUNNEL_FORM.patchForming * unsettled, unsettled, (lean * lx) / ll, (lean * ly) / ll);
      TOR.uTorB.value.set(Math.max(fun.narrow, 15) / 1000, fun.wide / 1000, 1, on ? 1 : 0);
      // Debris cloud: grows with the wind. For a strong tornado the lofted debris column rises
      // to meet the condensation funnel's tip; a weak one only raises a low dust whirl.
      TOR.uTorC.value.set(R / 1000, fun.dustTop / 1000, fun.dust, 0);
      (stormParams as unknown as { torProfile: Float32Array }).torProfile = TOR.uFunR.value; // (console: the funnel's radius profile, km)
      (stormParams as unknown as { torDrawn: number[] }).torDrawn = [snap.time, fun.tip, tor.vMax, tor.subvortices?.weight ?? 0, fun.wide, fun.dust]; // (console: drawn time, tip, V, multi-vortex weight, widest radius, dust)
      (stormParams as unknown as { torTubes: unknown }).torTubes = tubes; // (console: the suction vortices' tube inputs)
      // REND-31: the ground dust layer, from the wind that scours (the tornado's own, its
      // translation and the storm's), in the storm frame
      if (on) {
        groundDustTable(tor, snap.terrain, heading, groundWind);
        for (let i = 0; i < TOR.uGDust.value.length; i++) TOR.uGDust.value[i]!.fromArray(groundWind, 4 * i);
        TOR.uGDustK.value.set(R / 1000, tor.inflowDepth / 1000);
      } else TOR.uGDustK.value.set(R / 1000, 0);
      // Suction vortices (REND-20, REND-72), in the storm frame
      TOR.uSubN.value = tubes.n;
      TOR.uSubRc.value = tubes.core;
      TOR.uSubTwist.value = tubes.twist;
      for (let i = 0; i < TUBE_MAX; i++) TOR.uSub.value[i]!.fromArray(tubes.sub, 4 * i);
      for (let i = 0; i < TOR.uSubR4.value.length; i++) TOR.uSubR4.value[i]!.fromArray(tubes.radius, 4 * i);
      for (let i = 0; i < TOR.uSubE4.value.length; i++) TOR.uSubE4.value[i]!.fromArray(tubes.scale, 4 * i);
      TOR.uSpin.value = funnelTurn.to(clock.animT, (tor.rotation * tor.vMax) / R);
      funnelInfo = `funnel tip ${Math.round(fun.tip)} m · Δp ${(centralDeficit({ ...tor, vMax: tor.vMax * tor.overshoot }) / 1000).toFixed(1)} kPa · inflow condenses ${Math.round(fun.lcl)} m · base ${Math.round(wallBase)} m`;

      // Precip grid + radar, a few times a second.
      prof.mark("rain+radar");
      const now = performance.now();
      if (!stormParams.skip.precip && (now - radarAt > 400 || frame === 0)) {
        // The rain grid (~60 ms to compute): in the radar worker, which returns it with the scan a few
        // frames later (Spec 20 v1.2); here only when the storm starts or jumps in time, where the
        // parcels' rebuild needs it at once.
        const now0 = frame === 0 || radarAt < 0;
        radarAt = now;
        if (now0) {
          precipGrid(st, snap.time, pGrid, pSlot, pRadar);
          precipPending = true; // uploaded when a bake pass starts (see below)
        }
        const cp = camera.position.clone().applyMatrix4(w2s);
        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd).applyMatrix4(rot);
        // the radar sees the sim's own tornado: its live peak speed aloft and core radius (with the
        // spin-up and rope-out), outer decay and spin sense; none before it is spawned (time held at 0)
        st.torV = snap.time > 0 ? tor.vMax : 0;
        st.tor = { rMax: tor.rMax, alpha: tor.alpha, reach: outerReach(tor), rotation: tor.rotation };
        (stormParams as unknown as { radarState: unknown }).radarState = st; // (console checks)
        const site2 = radarSite.inStorm((x, z) => {
          const v = new THREE.Vector3(x, 0, z).applyMatrix4(w2s);
          return [v.x, -v.z];
        });
        radarCam = { x: cp.x, y: -cp.z, yaw: Math.atan2(fwd.x, -fwd.z) };
        const epoch = gridEpoch;
        radar.request(
          { echo: pRadar, slot: pSlot, st, mode: stormParams.radar, site: site2, debris: debrisEcho(site2, st), rot: heading, W: RADAR_PX, H: RADAR_PX },
          (px, scan, grids) => {
            // (a grid asked for before a jump in time is stale: the rebuild made its own)
            if (grids && epoch === gridEpoch) {
              pGrid.set(grids.rain);
              pSlot.set(grids.slot);
              pRadar.set(grids.echo);
              precipPending = true;
            }
            control.onRadar?.({ px, scan, cam: radarCam, stage: scan.st.stage, detail: `0.5° ${scan.mode} · ${stormParams.preset} · ${scan.st.stage} · ${funnelInfo}` });
          },
          now0 ? undefined : snap.time,
        );
        (stormParams as unknown as { radarSite: number[] }).radarSite = [+site2[0].toFixed(2), +site2[1].toFixed(2)]; // (console checks)
      }

      {
        // the parcel storm, splatted into the volume's grids; the volume renderer does the rest
        prof.mark("parcels");
        const E = stepParcels(snap, g, st, pm.flank);
        // rebuild the grids once the cloud could have moved far enough to show (STORM-19); after a
        // jump in time (the parcels rebuilt) at once
        bakeDt = snap.time > 0 ? clock.stormDt : (clock.stormDt * STORM_BAKE.lag) / STORM_BAKE.waitingLag; // (STORM-35)
        bakeThis = pacer.due(frame, bakeDt, stormParams.bakeEvery, stormParams.bakePacing) || skyReset;
        prof.mark("bake");
        // (what is left of the last rebuild goes first: it reads the parcels, the rain and the rectangles as they were)
        if (bakeNow()) prof.gpu("bake", () => work.finish());
        prof.mark("splat");
        const d0 = performance.now();
        if (bakeNow()) clouds.draw();
        cpuMs += performance.now() - d0;
      }

      // Bake the volume: everything at first, then a rebuild's part of the layers, spread over the frames until the next one.
      // A new rain field goes to the GPU only as a bake pass starts: changed part-way through, the
      // grid's slices baked before and after it disagreed and showed as horizontal stripes.
      prof.mark("bake");
      if (precipPending && ((bakeCursor === 0 && bakeNow()) || frame === 0)) {
        for (let i = 0; i < pGrid.length; i++) {
          pHalf[2 * i] = THREE.DataUtils.toHalfFloat(pGrid[i]!);
          pHalf[2 * i + 1] = THREE.DataUtils.toHalfFloat(pSlot[i]!);
        }
        precipTex.needsUpdate = true;
        precipPending = false;
        precipBox = precipExtent();
      }
      if (bakeNow()) rectsOn = false;
      if (frame !== 0 && bakeNow() && stormParams.footprint) {
        computeRects(st.torPos[0], st.torPos[1], Math.max(tor.rMax, 1) / 1000, snap.cloudBase / 1000);
        stormParams.footprintShare = { dens: coverage(densCur, GL, GRID.nh), light: coverage(lightCur, GL, GRID.nh), sky: coverage(skyCur, GLS, GRID.nh) };
      }
      prof.gpu("bake", () => {
        if (frame === 0) {
          for (let i = 0; i < 2; i++) {
            work.begin(bakeJobs(8));
            work.finish();
          }
          return;
        }
        if (stormParams.skip.grids) return;
        // (a jump in time, or a new storm: all at once)
        const whole = skyReset;
        if (bakeThis) work.begin(bakeJobs(1));
        work.run(whole ? 1 : pacer.share(bakeDt, stormParams.bakeEvery, stormParams.bakePacing));
      });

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
      prof.mark("scene");
      if (!stormParams.skip.hide) hideSimClouds(scene, true);
      const bgSave = scene.background;
      scene.background = null;
      renderer.setRenderTarget(sceneRT);
      // clear to nothing: a smoothed edge pixel's alpha says how much of it was drawn, and the
      // composite fills the rest with what lies behind
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      const ap = groundApron(scene);
      if (ap) scene.add(ap);
      const farSave = camera.far;
      camera.far = Math.max(farSave, APRON_FAR);
      camera.updateProjectionMatrix();
      prof.gpu("scene", () => renderOrig(scene, camera));
      if (ap) scene.remove(ap);
      scene.background = bgSave;
      if (!stormParams.skip.hide) hideSimClouds(scene, false);

      // 2. the storm volume (storm frame), with temporal accumulation
      prof.mark("volume");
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
      // fewer march steps at a lower tier: longer steps (Spec 21)
      (vu.uDbgV!.value as THREE.Vector4).x /= stormParams.marchSteps;
      vu.uFrame!.value = frame++ % 64;
      const check = stormParams.checker;
      [volRT, volPrev] = [volPrev, volRT];
      const key = `${stormParams.preset}|${stormParams.volumeScale}`;
      if (key !== lastKey || snap.time < lastTime) resetHistory = true;
      lastKey = key;
      lastTime = snap.time;
      vu.tHist!.value = volPrev.texture;
      vu.uDepPrevOn!.value = resetHistory ? 0 : 1;
      vu.uHistW!.value = resetHistory ? 0 : 0.85;
      resMat.uniforms.uHistOn!.value = resetHistory ? 0 : 1;
      resetHistory = false;
      (vu.uCheck!.value as THREE.Vector4).set(check ? 1 : 0, (vu.uFrame!.value as number) & 1, volRT.width, volRT.height);
      // history reprojection: storm-frame metres → world → last frame's clip space
      // The storm moves with the tornado, so a cloud point is fixed in the storm frame: map it
      // through LAST frame's storm frame to find where it was on screen. The town stands on the
      // ground instead (STORM-31).
      historyMaps(prevVP, havePrev ? prevS2W : s2w, s2w, vu.uPrevViewProj!.value as THREE.Matrix4, vu.uPrevViewProjG!.value as THREE.Matrix4);
      if (!stormParams.skip.tornado) prof.gpu("tornado", () => torBaker.bake((tor.vMax * clock.stormDt) / 1000, stormParams.bakeEvery, stormParams.bakePacing));
      vu.tDepPrev!.value = depPrev.texture;
      if (!stormParams.skip.volume)
        prof.gpu("volume", () => {
          if (check) {
            // half the rays, then the whole layer rebuilt from them and its history (STORM-18)
            renderer.setRenderTarget(volHalf);
            renderOrig(volScene, fsCam);
            resMat.uniforms.tHalf!.value = volHalf.texture;
            renderer.setRenderTarget(volRT);
            renderOrig(resScene, fsCam);
          } else {
            renderer.setRenderTarget(volRT);
            renderOrig(volScene, fsCam);
          }
        });
      // this frame's scene distances, for next frame's history test
      renderer.setRenderTarget(depRT);
      prof.gpu("depth", () => renderOrig(depScene, fsCam));
      [depRT, depPrev] = [depPrev, depRT];

      // 3. composite to the screen
      prof.mark("composite");
      const cu = compMat.uniforms;
      cu.tScene!.value = sceneRT.texture;
      cu.tDepth!.value = sceneRT.depthTexture;
      cu.tVol!.value = volRT.texture;
      (cu.uVolSize!.value as THREE.Vector2).set(volRT.width, volRT.height);
      (cu.uInvProj!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      (cu.uCamWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);
      (cu.uW2S!.value as THREE.Matrix4).copy(w2s);
      (cu.uSunW!.value as THREE.Vector3).copy(sunW);
      (cu.uViewProjM!.value as THREE.Matrix4).multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      cu.uLogFar!.value = logFar;
      cu.uExposure!.value = renderer.toneMappingExposure;
      const fogObj = scene.fog as THREE.Fog | null;
      if (fogObj) {
        (cu.uFogCol!.value as THREE.Color).copy(fogObj.color);
        (cu.uFogRange!.value as THREE.Vector2).set(fogObj.near, fogObj.far);
        cu.uDbg!.value = stormParams.debug;
      }
      renderer.setRenderTarget(null);
      prof.gpu("composite", () => renderOrig(compScene, fsCam));
      // the rain's lean and, for a camera in the rain, single drops (Spec 11 v2.13)
      const wind = snap.tornado.storm?.grid;
      if (wind && wind.version !== leanAt && frame % 30 === 0) {
        leanAt = wind.version;
        fillLean(wind, (k, x, y) => {
          leanHalf[2 * k] = THREE.DataUtils.toHalfFloat(x);
          leanHalf[2 * k + 1] = THREE.DataUtils.toHalfFloat(y);
        });
        leanTex.needsUpdate = true;
      }
      const here = camera.position.clone().applyMatrix4(w2s);
      const rainHere = camera.position.y < cb ? sampleGrid(pGrid, here.x, -here.z) * (U.uRainGround.value as number) : 0;
      if (rainHere > 0.02) {
        const at = { x: camera.position.x, y: Math.max(camera.position.y, 3), z: camera.position.z };
        rainDrops.update(camera, rainHere, clock.animT, windAt(at, snap.tornado, snap.terrain), sceneRT.depthTexture!, logFar, renderer.domElement.height);
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;
        renderOrig(rainDrops.scene, camera);
        renderer.autoClear = autoClear;
      }
      stormParams.afterRender?.(renderer);

      prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      prevS2W.copy(s2w);
      camera.far = farSave;
      camera.updateProjectionMatrix();
      havePrev = true;
      prof.endFrame();
    },
  };
}
