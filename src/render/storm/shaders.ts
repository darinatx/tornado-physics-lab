/**
 * The storm's shaders (Spec 11; moved from the storm POC).
 *
 * Speed comes from baking: the storm's coarse cloud/rain density and its sunlight and
 * skylight transmittance are written into 3D textures a few slices per frame. The per-pixel
 * raymarch then does ~3 texture fetches per sample (density, light, one erosion-noise
 * fetch) instead of evaluating fbm noise and a 5-step light march at every sample.
 *
 * Units are km inside these shaders. World axes (three.js): x = east, y = up, z = south.
 * Storm-relative (e, n) = (x, -z). Grid: e ∈ [-30, 90], n ∈ [-30, 60], h ∈ [0, 15] with
 * layers spaced as h = 15·v² (fine near the cloud base, coarse aloft).
 */

import { BAND_CURL, BAND_R0 } from "../../core/storm";
import { CHECK_GLSL } from "./checker";
import { EDGE_GLSL } from "./cloudEdge";
import { HISTORY_GLSL } from "./reproject";
import { TUBE_LEVELS, TUBE_MAX } from "./subvortexTubes";
import { RENDER, STORM_LOOK } from "../../config/render";

const GD = RENDER.groundDust;
const GD_N = GD.radii * GD.bearings;
const f1 = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

export const GRID = { e0: -30, e1: 90, n0: -30, n1: 60, htop: 15, nx: 240, ny: 180, nh: 80 };
/**
 * Fine nested grid around the mesocyclone: 125 m horizontally, 78 m vertically, ground to
 * 5 km. Wall cloud, tail cloud, the base, the hook's rain and the lower updraft are baked
 * here (with their own light), so they get real shape and self-shadowing.
 */
export const FINE = { e0: -6, n0: -5, size: 14, htop: 5, n: 112, nh: 64 };

export const COMMON = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  uniform sampler3D tNoise;
  uniform sampler2D tPrecip;
  uniform float uUseFine, uTime, uBaseH, uStriation, uTowerScale, uMesoAng;
  uniform float uRainAnvil; // 1: the rain falls out of the anvil overhang through clear air (LP)
  uniform float uMesoV, uTorVm, uTorRk; // mesocyclone wind (m/s), tornado wind (m/s) and core radius (km)
  uniform vec3 uSun;
  uniform sampler2D tLean; // the storm-relative ground wind over the drops' fall speed (km per km)
  // The storm's structure (reference spec "The structure"), storm frame km, from model.ts skeleton()
  uniform vec2 uUp, uTiltV, uShearV; // updraft base centre, its tilt per km of height, shear direction
  uniform vec3 uWallC;   // wall cloud centre and radius
  uniform vec2 uCoreP;   // forward-flank rain core
  // Whole-storm life cycle (lifecycle.ts): tower top (km), rain reached the ground 0..1, decay 0..1
  uniform float uTop, uRainGround, uDecay;
  // The cloud comes from the storm's parcels (simpleClouds.ts), splatted into tParcel (the coarse
  // grid's layout) and tParcelF (the fine grid's).
  uniform sampler3D tParcel, tParcelF;
  uniform float uRfd; // parcel mode: 0..1 the RFD's clear slot
  uniform sampler3D tSky; // parcel mode: skylight, its own half-resolution grid blended over time
  const vec4 GRID_EN = vec4(${GRID.e0.toFixed(1)}, ${GRID.n0.toFixed(1)}, ${(GRID.e1 - GRID.e0).toFixed(1)}, ${(GRID.n1 - GRID.n0).toFixed(1)});
  const float HTOP = ${GRID.htop.toFixed(1)};
  const vec4 PGRID = vec4(-25.0, -25.0, 80.0, 80.0);

  const vec3 F_MIN = vec3(${FINE.e0.toFixed(1)}, ${FINE.n0.toFixed(1)}, 0.0);
  const vec3 F_SIZE = vec3(${FINE.size.toFixed(1)}, ${FINE.size.toFixed(1)}, ${FINE.htop.toFixed(1)});
  vec3 toUVWFine(vec3 p) { return vec3((vec2(p.x, -p.z) - F_MIN.xy) / F_SIZE.xy, p.y / F_SIZE.z); }
  bool inFine(vec3 f) { return all(greaterThan(f, vec3(0.002))) && all(lessThan(f, vec3(0.998))); }
  vec3 toUVW(vec3 p) { // p = (x, h, z) km
    vec2 en = vec2(p.x, -p.z);
    return vec3((en - GRID_EN.xy) / GRID_EN.zw, sqrt(clamp(p.y / HTOP, 0.0, 1.0)));
  }
  float precipAt(vec2 en) {
    vec2 uv = (en - PGRID.xy) / PGRID.zw;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
    return texture(tPrecip, uv).r;
  }
  vec2 towerAxis(float h) { return uUp + uTiltV * max(h - uBaseH, 0.0); }
  // Visible extinction of rain (1/km) from the echo strength, the same way the radar reads it:
  // echo -> dBZ (radar.ts), dBZ -> rain rate by the WSR-88D relation Z = 300 R^1.4 (capped at
  // 100 mm/h: above that it's hail), rain rate -> extinction 0.4 R^0.75, which matches typical
  // visibilities in rain by Koschmieder (V = 3.9 / sigma): ~5 km at 2.5 mm/h, ~2 km at 10,
  // ~1 km at 25, ~0.5 km at 50. Yellow on the radar (40-45 dBZ, 12-28 mm/h) is 2.6-4.9 /km.
  float rainSigma(float P) {
    if (P <= 0.0) return 0.0;
    float dbz = 8.0 + 62.0 * (1.0 - exp(-1.5 * P));
    float R = min(pow(pow(10.0, dbz / 10.0) / 300.0, 1.0 / 1.4), 100.0);
    return 0.4 * pow(R, 0.75);
  }
  // 0..1: not on the storm's rear (upshear) side. Rain and cloud aloft belong to the storm's body,
  // downshear of the updraft; this cuts only the rear, where detached rain columns stood off the
  // storm. Its sides are left to the radar echo: cutting along the anvil's straight sides drew a
  // ruler-straight edge on the rain curtains seen along them. Ragged, so it never reads as a line.
  float notRear(vec2 en) {
    float s = dot(en - towerAxis(11.0), uShearV);
    float n = texture(tNoise, vec3(en.x / 6.0, 0.43, en.y / 6.0)).g;
    return smoothstep(-7.0, -4.0, s + (n - 0.5) * 3.0);
  }
  // Cloud texture turns with the actual wind: the mesocyclone (Rankine, R = 1.5 km) plus the
  // tornado's own circulation close in, so it turns faster near the tornado. Angular rate, rad/s.
  float mesoOmega(float r, float h) {
    float rm = r * 1000.0; // m
    float vm = uMesoV * (r < 1.5 ? r / 1.5 : 1.5 / r);
    vm = max(vm, ${f1(STORM_LOOK.lowMeso.v)} * min(r / ${f1(STORM_LOOK.lowMeso.r0)}, 1.0) * min(${f1(STORM_LOOK.lowMeso.r1)} / r, 1.0) * smoothstep(3.5, 1.5, h) * clamp(uMesoV / 28.0, 0.0, 1.0)); // the wall cloud, at its middle, turns fastest (STORM-35)
    float rt = max(uTorRk, 0.02);
    float vt = uTorVm * (r < rt ? r / rt : rt / r);
    // only the mesocyclone (3-8 km across) turns; outside ~5 km the air follows the storm's
    // inflow and outflow, not a circle (the flanking line must not orbit the storm)
    return min((vm + vt) / max(rm, 30.0), 0.1) * smoothstep(7.0, 1.5, h) * smoothstep(5.0, 3.0, r);
  }
  // Flow noise: two copies of the coordinates carried round by the flow, each restarted every
  // FLOW_T seconds and crossfaded, so the texture moves with the wind but never winds up.
  const float FLOW_T = 60.0;
  void flowFramesT(vec2 en, float h, float T, out vec2 e0, out vec2 e1, out float w0) {
    float om = mesoOmega(length(en), h);
    float off = -0.8 * length(en); // (each ring at its own moment, not the whole base together; by distance only: varying round the ring it slowed the turning to a crawl, or turned it back)
    float ph0 = fract(uTime / T + off), ph1 = fract(uTime / T + off + 0.5);
    float a0 = -om * (ph0 - 0.5) * T, a1 = -om * (ph1 - 0.5) * T;
    e0 = mat2(cos(a0), sin(a0), -sin(a0), cos(a0)) * en;
    e1 = mat2(cos(a1), sin(a1), -sin(a1), cos(a1)) * en + vec2(37.1, 11.7);
    w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  }
  void flowFrames(vec2 en, float h, out vec2 e0, out vec2 e1, out float w0) {
    float om = mesoOmega(length(en), h);
    float ph0 = fract(uTime / FLOW_T), ph1 = fract(uTime / FLOW_T + 0.5);
    // sample backwards along the flow so the pattern turns cyclonically (counter-clockwise)
    float a0 = -om * ph0 * FLOW_T, a1 = -om * ph1 * FLOW_T;
    e0 = mat2(cos(a0), sin(a0), -sin(a0), cos(a0)) * en;
    e1 = mat2(cos(a1), sin(a1), -sin(a1), cos(a1)) * en + vec2(37.1, 11.7);
    w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  }
  // variance-preserving blend, so the crossfade doesn't wash the texture out
  float fblend(float a, float b, float w) { return 0.5 + (mix(b, a, w) - 0.5) / sqrt(w * w + (1.0 - w) * (1.0 - w)); }
  vec4 fblend4(vec4 a, vec4 b, float w) { return 0.5 + (mix(b, a, w) - 0.5) / sqrt(w * w + (1.0 - w) * (1.0 - w)); }
  // Striations: smooth bands curving round the mesocyclone, turning with it (the rotating
  // updraft base's laminar look). Noise stretched along the circulation, fine across it.
  // where along the spiral arms a point lies (they cross the circles at ~20 deg, five of them), 0..1; uneven, broken by noise
  float spiral(vec2 en, float h) {
    float r = max(length(en), 0.15);
    float th = atan(en.y, en.x) - uMesoAng * 0.9 + 2.6 * log(r);
    float wn = texture(tNoise, vec3(cos(th) * 0.22, h * 0.25 + 0.17, sin(th) * 0.22)).g;
    return 0.5 + 0.5 * smoothstep(0.08, 0.5, r) * sin(5.0 * th + 5.0 * (wn - 0.5)); // (none on the axis itself, where five arms would meet in a star)
  }
  float striation(vec2 en, float h) {
    float r = length(en);
    return mix(0.5, 0.18 + 0.64 * spiral(en, h), smoothstep(3.6, 1.4, r));
  }
`;

const DENS_SAMPLE = /* glsl */ `
  uniform sampler3D tDens, tDensF;
  vec2 sampleDens(vec3 p) {
    vec3 f = toUVWFine(p);
    if (inFine(f)) return texture(tDensF, f).rg;
    return texture(tDens, toUVW(p)).rg;
  }
`;

export const fullscreenVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/** Bake pass 1: coarse cloud (r, 0..1 soft coverage) and rain extinction (g, 1/km). */
export const bakeDensityFrag = /* glsl */ `
  ${COMMON}
  uniform float uLayerV, uFine;
  varying vec2 vUv;
  void main() {
    bool fine = uFine > 0.5;
    float h = fine ? F_SIZE.z * uLayerV : HTOP * uLayerV * uLayerV;
    vec2 en = fine ? F_MIN.xy + vUv * F_SIZE.xy : GRID_EN.xy + vUv * GRID_EN.zw;
    vec2 e0, e1; float w0;
    flowFrames(en, h, e0, e1, w0);
    vec3 q0 = vec3(e0.x, h - uTime * 0.004, e0.y), q1 = vec3(e1.x, h - uTime * 0.004, e1.y);
    float big = fblend(texture(tNoise, q0 / 16.0).g, texture(tNoise, q1 / 16.0).g, w0);
    // the fine grid can hold smaller billows
    float cloud = 0.0;

    float Pq = precipAt(en - uTiltV * max(h - uBaseH, 0.0) * 0.5); // shafts lean with the updraft's tilt
    float lam = 0.0;
    {
      // The parcels' summed cover (each a smooth ellipsoid), roughened at its edges by the same
      // flow-carried billows as the analytic clouds, so the edges are cloud, not spheres.
      float lv = uLayerV;
      if (!fine && h > 6.5 && h < 11.6) {
        // the anvil's underside: pouches 1.5-3 km across hanging from it, and longer streaks along the wind
        float dA0 = length(en - towerAxis(h));
        float az = smoothstep(4.0, 9.0, dA0) * (1.0 - smoothstep(10.6, 11.6, h));
        if (az > 0.0) {
          vec2 sh = vec2(dot(en, uShearV), dot(en, vec2(-uShearV.y, uShearV.x)));
          float pou = texture(tNoise, vec3(en.x / 9.0, 0.37, en.y / 9.0)).r;
          float str = texture(tNoise, vec3(sh.x / 60.0, 0.71, sh.y / 14.0)).g;
          float dh = az * ((pou - 0.45) * 1.7 + (str - 0.5) * 2.6);
          lv = sqrt(clamp((h + dh) / HTOP, 0.0, 1.0));
        }
      }
      if (h > uBaseH - 0.5 && h < uBaseH + 1.4) {
        float rw = smoothstep(0.06, 0.35, precipAt(en)) * smoothstep(uBaseH + 1.4, uBaseH + 0.6, h);
        if (rw > 0.0) {
          float r1 = texture(tNoise, vec3(e0.x / 5.0, 0.13, e0.y / 5.0)).r, r2 = texture(tNoise, vec3(e0.x / 1.7, 0.83, e0.y / 1.7)).r;
          float hh = h + rw * ((r1 - 0.42) * 1.0 + (r2 - 0.42) * 0.7);
          lv = fine ? clamp(hh / F_SIZE.z, 0.0, 1.0) : sqrt(clamp(hh / HTOP, 0.0, 1.0));
        }
      }
      if (fine && h > uBaseH - 0.95 && h < uBaseH + 0.5) {
        float rb = length(en), wb = smoothstep(3.6, 1.8, rb) * smoothstep(0.12, 0.5, rb) * clamp(uMesoV / 18.0, 0.0, 1.0);
        if (wb > 0.0) {
          vec2 b0, b1; float bw;
          flowFramesT(en, h, 36.0, b0, b1, bw);
          float cl = fblend(texture(tNoise, vec3(b0.x, 0.6, b0.y) / 2.2).r, texture(tNoise, vec3(b1.x, 0.6, b1.y) / 2.2).r, bw); // lumps ~500 m across, going round with the wind
          lv = clamp(lv + wb * ((spiral(en, h) - 0.5) * 0.16 + (smoothstep(0.3, 0.7, cl) - 0.5) * 0.24) / F_SIZE.z, 0.0, 1.0);
        }
      }
      vec2 cg = fine ? texture(tParcelF, vec3(vUv, lv)).rg : texture(tParcel, vec3(vUv, lv)).rg;
      float c = cg.r;
      // Clear air: under 0.05 of parcel cover the roughening below can add at most 0.037 (four
      // variance-preserved noises, each within ±0.71, times edge(0.05) = 0.028), so f stays under
      // the 0.12 where cloud starts: the cloud is exactly 0 and the noise reads are skipped (STORM-14).
      if (c >= 0.05) {
      float bil = fblend(texture(tNoise, q0 / 5.5).r, texture(tNoise, q1 / 5.5).r, w0);
      lam = clamp(cg.g / max(c, 1e-3), 0.0, 1.0);
      float edge = smoothstep(0.0, 0.5, c) * (1.0 - smoothstep(0.8, 1.6, c));
      // convective cloud: rounded lobes ~1-2 km across (the grid resolves them, so the baked light
      // shades their creases), on top of the larger billows; laminar cloud keeps a smooth outline
      float ls2 = 2.4 * clamp(uTowerScale, 0.45, 1.0); // lobes sized to the cloud (a young cumulus is small)
      float lob = fblend(texture(tNoise, q0 / ls2).r, texture(tNoise, q1 / ls2).r, w0);
      float f = c + ((bil - 0.5) * 0.55 + (big - 0.5) * 0.3 + (lob - 0.5) * 0.6 * (1.0 - lam)) * edge * (1.0 - 0.75 * lam);
      // the fine grid resolves 100-300 m detail: put it in the density itself (lit by the bake), so
      // close views have crisp lumps instead of soft balloons
      if (fine) f += (fblend(texture(tNoise, q0 / 0.35).r, texture(tNoise, q1 / 0.35).r, w0) - 0.5) * (0.4 + 0.7 * smoothstep(uBaseH - 0.55, uBaseH - 0.75, h)) * edge * (1.0 - lam);
      // (the coarse grid's 500 m voxels: a gentler ramp, so the cloud fades in over a voxel or two.
      // The steep one made each voxel nearly all or nothing, and from afar the towers showed the
      // voxels as blocks, the ray steps aliasing on their hard faces as diagonal hatching)
      cloud = fine ? smoothstep(0.22, 0.7, f) : smoothstep(0.12, 0.85, f);
      // the anvil's top is flat at the tropopause: the cloud ends there sharply (splatted ellipsoids
      // poked their rounded caps above it), except the overshooting top over the updraft
      float ot = 1.0 - smoothstep(2.5, 4.0, length(en - towerAxis(h)));
      cloud *= mix(1.0 - smoothstep(uTop - 0.05, uTop + 0.15, h), 1.0, ot);
      if (!fine && h > 6.5) { // the anvil thins to a veil downwind, its thin edges first (its far end was a glassy sheet with a bright rim)
        float farA = smoothstep(20.0, 62.0, dot(en - towerAxis(h), uShearV));
        cloud *= mix(1.0, 0.5 * smoothstep(0.3, 1.7, c), farA);
        // away from the tower its sides fray out over kilometres too (cut off sharply they shone as a scalloped rim)
        cloud *= mix(1.0, 0.75 * smoothstep(0.2, 2.4, c), smoothstep(6.0, 16.0, length(en - towerAxis(h))) * (1.0 - farA));
      }
      // Striations: on a rotating updraft's lower part, smooth bands spiralling round it (the
      // mesocyclone's laminar inflow wrapping in), ~0.7 km apart, turning with the rotation
      {
        float mk = clamp(uMesoV / 18.0, 0.0, 1.0);
        vec2 dA = en - towerAxis(h);
        float rA = length(dA);
        float zone = smoothstep(uBaseH + 0.3, uBaseH + 0.9, h) * (1.0 - smoothstep(uBaseH + 3.0, uBaseH + 4.5, h))
                   * (1.0 - smoothstep(3.2, 4.6, rA / max(uTowerScale, 0.5))) * mk;
        if (zone > 0.0) {
          // grooves in the updraft's own surface: nearly level rings stacked like plates (a small
          // pitch), multiplying its density, not separate see-through sheets
          float th = atan(dA.y, dA.x) - uMesoAng * 0.5;
          float band = 0.5 + 0.5 * sin(6.2832 * (h - uBaseH) / 0.7 + th * -4.0);
          cloud *= 1.0 - 0.4 * zone * (1.0 - band);
          lam = max(lam, 0.3 * zone);
        }
      }
      // the rain-free base's underside is fairly flat and smooth next to the updraft's lumpy sides
      // (by height, not by parcel kind; the wall cloud below the base stays ragged)
      // (only under the updraft: a global height band smoothed the beaver tail into a tube and the
      // forward-flank cloud into boards)
      float under = 1.0 - smoothstep(2.5, 4.0, length(en - towerAxis(uBaseH)) / max(uTowerScale, 0.5));
      lam = max(lam, 0.6 * under * smoothstep(uBaseH - 0.05, uBaseH + 0.05, h) * (1.0 - smoothstep(uBaseH + 0.3, uBaseH + 0.6, h)));
      // The RFD's clear slot as a chaser sees it: not a hole in the base but a notch in its edge
      // beside the wall cloud, open to the clear air of the rear flank (W/NW) and curling
      // cyclonically round the wall's south side, narrowing as it goes, cut up from the base into
      // the lower cloud with ragged edges.
      {
        vec2 dw = en - uWallC.xy;
        float r = length(dw);
        float a = atan(dw.y, dw.x);
        a = a < 0.0 ? a + 6.2832 : a; // CCW from east: W = pi, S = 1.5 pi
        float along = clamp((a - 2.5) / (4.9 - 2.5), 0.0, 1.0); // 0 at the open WNW end, 1 at the tip (S)
        float sector = smoothstep(2.3, 2.7, a) * (1.0 - smoothstep(4.6, 5.0, a));
        float w = mix(1.8, 0.35, along);
        float rIn = uWallC.z + 0.15;
        float rr = r + (bil - 0.5) * 0.7;
        float band = smoothstep(rIn, rIn + 0.2, rr) * (1.0 - smoothstep(rIn + w, rIn + w + 0.6, rr));
        float depth = 1.0 - smoothstep(uBaseH + 1.0, uBaseH + 2.4, h + (big - 0.5) * 0.6);
        cloud *= 1.0 - uRfd * sector * band * depth;
      }
      }
    }

    // Rain: curtains below the base slanting with the low-level shear, and rain shafts above the
    // base rising toward the anvil base, thinning with height (not over the rear flank, where the
    // RFD's descending air is drying).
    float rain = 0.0;
    if (h < uBaseH + 1.0) {
      // curtains slant with the low-level wind: in parcel mode ~0.7 km over the fall
      vec2 q2 = en - vec2(0.5, 0.25) * h;
      // the curtains' sides are ragged: the echo looked up through a ~1 km warp, so the rain
      // doesn't end in a straight vertical wall
      // (varying with height too: a warp the same at every height left a ruler-straight vertical edge)
      q2 += (vec2(texture(tNoise, vec3(en.x / 3.0, 0.21 + h / 2.5, en.y / 3.0)).g, texture(tNoise, vec3(en.x / 3.0, 0.67 + h / 2.5, en.y / 3.0)).g) - 0.5) * 3.0;
      q2 += (vec2(texture(tNoise, vec3(en.x / 1.1, 0.43 + h / 0.9, en.y / 1.1)).r, texture(tNoise, vec3(en.x / 1.1, 0.89 + h / 0.9, en.y / 1.1)).r) - 0.5) * 1.2;
      float P = precipAt(q2);
      float hT = h;
      {
        // shafts 1-2 km across that hang from the cloud and lean with the wind, on top of the echo
        float a1 = texture(tNoise, vec3(q2.x / 6.5, 0.15 + h / 40.0, q2.y / 6.5)).g;
        float a2 = texture(tNoise, vec3(q2.x / 2.6, 0.55 + h / 26.0, q2.y / 2.6)).g;
        float shaft = smoothstep(0.34, 0.66, 0.55 * a1 + 0.45 * a2);
        P *= mix(0.5, 1.25, shaft);
        // the top of the rain follows the cloud's own lumps instead of one height
        hT = h + (big - 0.5) * 0.9 + (a2 - 0.5) * 0.8;
      }
      // the rain reaches up into the cloud it falls from (wherever there is cloud just above), so
      // no sliver of clear air shows between the cloud's softened underside and the rain's top;
      // in clear air it still stops at the base
      float cAb = texture(tParcel, toUVW(vec3(en.x, h + 0.4, -en.y))).r;
      float fadeTop = max(1.0 - smoothstep(uBaseH - 0.2, uBaseH + 0.45, hT), smoothstep(0.1, 0.4, cAb) * (1.0 - smoothstep(uBaseH + 0.5, uBaseH + 1.0, h)));
      fadeTop = max(fadeTop, uRainAnvil);
      rain = rainSigma(P) * uRainGround * fadeTop;
      // under the clear slot the RFD's descending air carries only a light curtain
    }
    if (h > uBaseH - 0.1 && h < 8.0 + 3.0 * uRainAnvil) {
      float rear = smoothstep(3.8, 2.2, length(en)) * smoothstep(1.2, -0.5, en.y - 0.3 * en.x);
      // (an LP's shafts reach up to the anvil they fall from, ~8-10 km)
      float aloft = 0.7 * rainSigma(Pq) * smoothstep(uBaseH - 0.1, uBaseH + 0.3, h) * (1.0 - mix(smoothstep(4.0, 9.2, h), smoothstep(7.5, 10.5, h), uRainAnvil)) * (1.0 - rear) * notRear(en);
      // (parcel mode) above the base, rain is only where there is cloud for it to fall from: in
      // clear air it drew a grey column from the ground up past the base, hiding the base's edge
      // (an LP's rain falls from the anvil through clear air: no cloud of its own under it; its
      // shafts reach up toward the anvil base, thinning with height)
      aloft *= mix(smoothstep(0.05, 0.4, cloud), 1.0, uRainAnvil);
      rain = max(rain, aloft * (0.6 + 0.8 * big));
    }
    float dw = h > uBaseH + 0.8 && h < uTop - 1.6 ? dot(en - towerAxis(h), uShearV) : 0.0;
    if (dw > 1.5 && uRainGround > 0.0) {
      // under the anvil, snow and rain falling out of it over the heavy echo: a soft grey body joining
      // the forward flank's cloud to the anvil. Its sides ragged and leaning, so it is no curtain on a rail.
      vec2 qv = en - uTiltV * (h - uBaseH) * 0.35;
      qv += (vec2(texture(tNoise, vec3(en.x / 7.0, h / 9.0, en.y / 7.0)).g, texture(tNoise, vec3(en.x / 7.0 + 0.4, h / 9.0, en.y / 7.0)).g) - 0.5) * 6.0;
      float Pv = precipAt(qv);
      float v = (0.35 * smoothstep(0.08, 0.35, Pv) + 0.65 * smoothstep(0.3, 0.95, Pv)) * smoothstep(uBaseH + 0.8, uBaseH + 2.6, h) * (1.0 - smoothstep(uTop - 2.6, uTop - 1.6, h)) * notRear(en);
      v *= smoothstep(1.5, 5.0, dw); // downwind of the tower, not in front of it
      float st = texture(tNoise, vec3(qv.x / 5.0, h / 30.0, qv.y / 5.0)).g;
      rain = max(rain, uRainGround * 1.1 * v * (0.65 + 0.7 * st));
    }
    gl_FragColor = vec4(cloud, rain, lam * step(0.001, cloud), 1.0);
  }
`;

/** Bake pass 2: sun transmittance (r) and sky (upward) transmittance (g) per voxel. */
export const bakeLightFrag = /* glsl */ `
  ${COMMON}
  ${DENS_SAMPLE}
  uniform float uLayerV, uFine;
  varying vec2 vUv;
  void main() {
    bool fine = uFine > 0.5;
    float h = fine ? F_SIZE.z * uLayerV : HTOP * uLayerV * uLayerV;
    vec2 en = fine ? F_MIN.xy + vUv * F_SIZE.xy : GRID_EN.xy + vUv * GRID_EN.zw;
    // 1/km: the fine grid's edges are sharper. Parcel mode: both grids hold the same cloud, so the
    // same value (different, the fine grid's cloud was darker and its top drew a horizontal edge)
    // Parcel mode: the shadows use the same extinction the eye sees (the raymarch's 22/km). At 9/km a
    // cloud's thin edges looked solid but let the sun through, drawing bright lines along every
    // downward-facing edge and leaving the forward flank unshadowed under the anvil.
    float SIG_C = 20.0;
    vec3 p = vec3(en.x, h, -en.y);
    // Each voxel starts its marches at its own fraction of a step (a fixed per-voxel hash, so it
    // doesn't flicker): marches that all started on the voxel stepped through the cloud in lockstep
    // layer by layer, and their error showed as horizontal bands on the shaded sides.
    float jit = fract(sin(dot(vec3(vUv * 512.0, uLayerV * 97.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    // (parcel mode: a 60 m first step in the coarse grid too. With 200 m, 4 optical depths of
    // cloud, each voxel's random start fraction decided most of its shadow, so neighbouring voxels
    // differed wildly: 500 m blocks and vertical streaks over the sunlit tower from afar)
    float tau = 0.0, ls = 0.06;
    vec3 lp = p - uSun * ls * (1.0 - jit);
    for (int i = 0; i < 30; i++) {
      lp += uSun * ls;
      if (lp.y > HTOP) break;
      vec2 d = sampleDens(lp);
      tau += (d.r * SIG_C + d.g) * ls;
      ls *= fine ? 1.2 : 1.16; // the fine march must reach as far as the coarse one (~16+ km): a short
      // march left cells near the fine box's top 'sunlit' under the tower and drew a bright window
    }
    // (g: skylight has its own grid, bakeSkyFrag; 1 here, read by the ground's shading)
    float sideL = 0.35;
    if (h < uBaseH + 3.4) { // (above, nothing reads it)
      sideL = 0.0;
      // three ways, level: toward the sun's side of the horizon and 60 degrees either side of it
      vec2 az = normalize(uSun.xz);
      for (int k = 0; k < 3; k++) {
        float a = (float(k) - 1.0) * 1.05, ca = cos(a), sa = sin(a);
        vec3 dir = normalize(vec3(az.x * ca - az.y * sa, -0.04, az.x * sa + az.y * ca));
        float ts = 0.0, st = 0.16;
        vec3 q = p + dir * st * (jit - 0.5);
        for (int i = 0; i < 4; i++) {
          q += dir * st;
          if (q.y < 0.0) break;
          vec2 d = sampleDens(q);
          ts += (d.r * 20.0 + d.g) * st;
          st *= 2.4;
        }
        sideL += (k == 1 ? 0.5 : 0.25) * exp(-ts * 0.22);
      }
    }
    gl_FragColor = vec4(exp(-tau), sideL, 0.0, 1.0);
  }
`;

/**
 * Parcel mode: skylight on its own half-resolution grid. Each frame every voxel marches four tilted
 * directions with a new random rotation and start offset, and the result is blended into the
 * previous frames' (an exponential average). A fixed random offset per voxel left blotches the
 * size of a grid cell; averaged over frames the noise goes away, and skylight changes slowly in
 * space, so half resolution loses nothing.
 */
export const bakeSkyFrag = /* glsl */ `
  ${COMMON}
  ${DENS_SAMPLE}
  uniform sampler3D tSkyPrev;
  uniform float uLayerV, uSkySeed, uSkyBlend;
  uniform vec4 uPrevRect; // (STORM-17) the cells this layer blended last time; the rest start afresh
  varying vec2 vUv;
  float hash3(vec3 v) { return fract(sin(dot(v, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  void main() {
    float h = HTOP * uLayerV * uLayerV;
    vec2 en = GRID_EN.xy + vUv * GRID_EN.zw;
    vec3 p = vec3(en.x, h, -en.y);
    const float SIG_C = 20.0;
    float jit = hash3(vec3(vUv * 256.0, uLayerV * 53.0 + uSkySeed));
    float rotA = hash3(vec3(vUv * 311.0 + uSkySeed, uLayerV * 17.0)) * 6.2832, cr = cos(rotA), sr = sin(rotA);
    const vec3 SKY_DIRS[4] = vec3[4](vec3(0.64, 0.77, 0.0), vec3(-0.64, 0.77, 0.0), vec3(0.0, 0.77, 0.64), vec3(0.0, 0.77, -0.64));
    float amb = 0.0;
    // km per step: ~9.6 km reach (the anvil overhead takes the sky). 0.8 km steps, four directions a
    // frame (turned at random each frame, averaged over frames): 1.6 km steps skipped over the thin
    // anvil, so the forward flank's cloud under it got the whole sky and stood out bright white
    const float sls = 0.8;
    for (int k = 0; k < 4; k++) {
      vec3 d0 = SKY_DIRS[k];
      vec3 dir = vec3(d0.x * cr - d0.z * sr, d0.y, d0.x * sr + d0.z * cr);
      float tauUp = 0.0;
      vec3 lp = p + dir * sls * (fract(jit + 0.25 * float(k)) - 1.0);
      for (int i = 0; i < 12; i++) {
        lp += dir * sls;
        if (lp.y > HTOP) break;
        vec2 d = sampleDens(lp);
        tauUp += (d.r * SIG_C + d.g) * sls;
      }
      amb += 0.25 * exp(-tauUp * 0.18);
    }
    float prev = texture(tSkyPrev, vec3(vUv, uLayerV)).r;
    vec2 tc = floor(gl_FragCoord.xy);
    bool fresh = any(lessThan(tc, uPrevRect.xy)) || any(greaterThan(tc, uPrevRect.zw));
    gl_FragColor = vec4(mix(prev, amb, fresh ? 1.0 : uSkyBlend), 0.0, 0.0, 1.0);
  }
`;

/**
 * The tornado (condensation funnel, debris cloud, suction vortices) as a density function.
 * It is baked every frame into a small grid of its own around the tornado, with its own
 * lighting, so the raymarch reads two textures instead of evaluating this at every step.
 */
export const TORGRID = { n: 128, nh: 72 };
const TOR_FUNCS = /* glsl */ `
  const float SIG_F = 45.0; // 1/km, condensation funnel (dense cloud)
  const float SIG_D = 16.0; // 1/km, dust and debris (a violent tornado's debris cloud is near-opaque)
  uniform vec4 uTorGrid; // the tornado grid: centre e, n (km), half-width (km), top (km)
  vec3 toUVWTor(vec3 p) { return vec3((vec2(p.x, -p.z) - uTorGrid.xy) / (2.0 * uTorGrid.z) + 0.5, p.y / uTorGrid.w); }
  bool inTorGrid(vec3 u) { return all(greaterThan(u, vec3(0.0))) && all(lessThan(u, vec3(1.0))); }
  // ---- Tornado, rendered as part of the cloud volume ----
  uniform vec4 uTorA; // base e, base n (km), top height (km, inside the wall cloud), rope-out 0..1
  uniform vec4 uTorB; // r0, rTop (km), condensation reach 0..1, on
  uniform vec4 uTorC; // debris-cloud radius scale R (km), debris column top (km), dust strength, (unused)
  // REND-31: the ground wind (m/s) at ${GD.radii} distances (0 to ${GD.reach}·R) × ${GD.bearings} bearings, radius-major
  uniform vec4 uGDust[${GD_N / 4}];
  uniform vec2 uGDustK; // R (km), the dust layer's depth (the inflow depth, km); 0: none
  float gdU(int idx) {
    vec4 v = uGDust[idx / 4];
    int c = idx - 4 * (idx / 4);
    return c == 0 ? v.x : c == 1 ? v.y : c == 2 ? v.z : v.w;
  }
  // REND-31 (groundDustAt): the saltation flux of the table's wind, thinning out toward the grid's edge
  float groundDust(vec2 rel) {
    float R = uGDustK.x;
    float d = length(rel);
    float fr = d / (${f1(GD.reach)} * R) * ${f1(GD.radii - 1)};
    if (fr >= ${f1(GD.radii - 1)} || d >= ${f1(GD.fadeEnd)} * R) return 0.0;
    int i = int(floor(fr));
    float ti = fr - float(i);
    float fa = atan(rel.y, rel.x) / 6.2831853 * ${f1(GD.bearings)};
    if (fa < 0.0) fa += ${f1(GD.bearings)};
    int j = int(min(floor(fa), ${f1(GD.bearings - 1)}));
    float tj = fa - float(j);
    int j1 = j + 1 >= ${GD.bearings} ? 0 : j + 1;
    float a = mix(gdU(i * ${GD.bearings} + j), gdU(i * ${GD.bearings} + j1), tj);
    float b = mix(gdU((i + 1) * ${GD.bearings} + j), gdU((i + 1) * ${GD.bearings} + j1), tj);
    float u = mix(a, b, ti);
    const float UT = ${f1(RENDER.dustLiftSpeed)}, UF = ${f1(RENDER.dustLiftSpeed + RENDER.dustRamp)};
    if (u <= UT) return 0.0;
    float flux = min(1.0, u * (u * u - UT * UT) / (UF * (UF * UF - UT * UT)));
    return flux * (1.0 - smoothstep(${f1(GD.fadeStart)} * R, ${f1(GD.fadeEnd)} * R, d));
  }
  // Suction vortices (Spec 06 v1.22, REND-20), from the sim: how many, r_c (km), per vortex its
  // centre from the axis (e, n km), dust strength and dust top (km), and its tube's radius (km)
  // at the funnel's heights, 24 per vortex, packed four to a vec4
  uniform float uSubN;
  uniform float uSubRc;
  uniform float uSubTwist; // REND-25: the tubes' trail, rad per km of height (storm frame)
  uniform vec4 uSub[${TUBE_MAX}];
  uniform vec4 uSubR4[${(TUBE_MAX * TUBE_LEVELS) / 4}];
  float subR(int idx) {
    vec4 v = uSubR4[idx / 4];
    int c = idx - 4 * (idx / 4);
    return c == 0 ? v.x : c == 1 ? v.y : c == 2 ? v.z : v.w;
  }
  // v1.29 (REND-20): e at the funnel's heights, the drawn funnel's radius over its condensation's:
  // the tubes and their whirls are drawn at e of the vortices' distance from the axis
  uniform vec4 uSubE4[${TUBE_LEVELS / 4}];
  float subE(int j) {
    vec4 v = uSubE4[j / 4];
    int c = j - 4 * (j / 4);
    return c == 0 ? v.x : c == 1 ? v.y : c == 2 ? v.z : v.w;
  }
  // the forming funnel. x: how far the height where air condenses differs between parcels (km; 125 m per deg C
  // of dew-point spread), y: how unsettled the vortex is (0..1), zw: how far its top leans from its foot (e, n; km)
  uniform vec4 uForm;
  uniform float uSpin;  // rad, how far the funnel has turned (Spec 06 REND-70)
  uniform float uFunMode; // 1: radius profile from the sim's condensation physics (uFunR)
  uniform float uFunR[24]; // km, at heights z0 + (z1 − z0)·(i / 23)² (REND-29)
  uniform vec3 uFunZ; // the profile's lowest tip z0, its top z1 (the condensation level H), and where the funnel ends in the cloud (km)
  // REND-29: where height h (km) falls among the profile's levels (a fractional index)
  float profIdx(float h) { return sqrt(clamp((h - uFunZ.x) / max(uFunZ.y - uFunZ.x, 1e-6), 0.0, 1.0)) * 23.0; }

  vec2 torAxis(float y) { // y = h / top, returns (e, n) km
    vec2 a = mix(uTorA.xy, vec2(0.0), y);
    a += uTorA.w * vec2(0.7 * sin(y * 3.14159), -0.22 * sin(y * 6.283 + uTime * 0.05));
    float r = uTorB.x;
    a += vec2(sin(y * 9.0 + uTime * 0.3), -cos(y * 7.0 + uTime * 0.25)) * r * 0.12;
    a += uForm.zw * smoothstep(0.08, 0.75, y) + uForm.y * 0.05 * smoothstep(0.06, 0.45, y) * vec2(sin(y * 12.0 - uTime * 0.22), cos(y * 9.0 - uTime * 0.17)); // leaning into the wall cloud, and kinked while it forms
    return a;
  }
  // the funnel opens like a trumpet over its last 300 m and on up to the storm's base (stormLayer.ts, funWide)
  float funWide(float h) { float u = clamp((h - uFunZ.y + 0.3) / max(uTorA.z - uFunZ.y + 0.3, 0.3), 0.0, 1.0); return 1.0 + u * u; }
  float torRadius(float h) { // h: height (km)
    if (uFunMode > 0.5) {
      if (h < uFunZ.x || h > max(uFunZ.y, uFunZ.z)) return 0.0;
      if (h >= uFunZ.y) return uFunR[23] * funWide(h) / funWide(uFunZ.y); // into the wall cloud at its reach (REND-28)
      float fy = profIdx(h);
      int i = int(min(floor(fy), 22.0));
      return mix(uFunR[i], uFunR[i + 1], fy - float(i));
    }
    float y = clamp(h / uTorA.z, 0.0, 1.0);
    float r0 = uTorB.x, rT = uTorB.y;
    return mix(r0, r0 * 1.4, y) + max(rT - r0 * 1.4, 0.0) * pow(smoothstep(0.35, 1.0, y), 1.8);
  }
  // (condensate, dust) coverage 0..1
  // (condensate, dust, billow texture) — the texture is used to mottle the funnel's shading
  vec3 funnelDens3(vec3 p) {
    float h = p.y, top = uTorA.z;
    if (uTorB.w < 0.5 || h < 0.0 || h > top + 0.05) return vec3(0.0, 0.0, 0.5);
    vec2 en = vec2(p.x, -p.z);
    float y = h / top;
    vec2 ax = torAxis(y);
    vec2 rel = en - ax;
    float d = length(rel);
    float cs = cos(uSpin), sn = sin(uSpin);
    vec2 relr = mat2(cs, -sn, sn, cs) * rel; // sample backwards: the texture turns counter-clockwise
    // Cloud-like texture, the same recipe as the storm's clouds: a soft coverage field eroded by
    // billows (~80 m) and wisps (~25 m), turning with the vortex and rising with its updraft.
    vec3 qc = vec3(relr.x, h - uTime * 0.02, relr.y);
    float bil = texture(tNoise, qc * 1.8).r;   // ~140 m billows (the dust's)
    float nd = texture(tNoise, qc * 6.0).b;    // ~40 m wisps
    float ang = atan(relr.y, relr.x) + y * -4.0; // leaning up to the right, as air rising in a counter-clockwise turn does
    float n = texture(tNoise, vec3(cos(ang) * 0.3, h * 2.0 - uTime * 0.01, sin(ang) * 0.3)).g; // faint helical banding
    // the air it draws in is patchy while it forms, some of it drier: each patch condenses at its own height
    float pat = (n - 0.5) * 1.6 + (bil - 0.5) * 1.8 + (nd - 0.5) * 0.7;
    float r = max(torRadius(h + uForm.x * (pat + 1.5 * uForm.y * exp(-h * h / 0.012))), 1e-4);
    // A condensation funnel is a smooth, sharp-edged surface (the pressure isosurface), marked by
    // spiral bands winding up it, not a cumulus (Spec 06 v1.26): full inside 0.85 of its radius,
    // none outside it, the outline roughened by the fine wisps by at most 3 %. (Billow erosion and
    // billow-by-billow relief made it lumpy cauliflower cloud.)
    float edgeR = 1.0 + (nd - 0.5) * 0.06;
    // torn where it turns into the wall cloud, not a clean rim
    float upK = smoothstep(uFunZ.y - 0.35, uFunZ.y + 0.05, h);
    edgeR += (1.0 - upK) * ((n - 0.5) * 0.42 + (bil - 0.5) * 0.12); // its sides bulge and pinch, turning with it (a lathe-turned column otherwise)
    edgeR += upK * ((bil - 0.5) * 0.6 + (n - 0.5) * 0.8 - (nd - 0.5) * 0.05);
    float soft = uForm.y;
    float cond = 1.0 - smoothstep(${f1(1 - RENDER.funnelEdge)} - 0.5 * max(soft, 0.8 * upK), 1.0, d / (r * edgeR)); // (funnelCover)
    if (soft > 0.0) cond *= mix(1.0, smoothstep(0.28, 0.6, 0.5 * bil + 0.3 * n + 0.2 * nd + 0.3 * smoothstep(uFunZ.x, uFunZ.y, h)), soft); // thin and torn toward the tip
    // relief: the spiral bands, gently lit and shadowed
    float relief = clamp(0.88 + (n - 0.5) * 1.25 + (bil - 0.5) * 0.45, 0.45, 1.2); // (deeper: a tube as wide as this is ribbed and streaked)
    float edge = 1.0 - uTorB.z; // descending tip, ragged
    float tipF = smoothstep(edge, edge + 0.04, y + (nd - 0.5) * 0.08);
    cond *= tipF;
    // REND-28: it ends in the wall cloud, fading out over the metres above its base
    cond *= 1.0 - smoothstep(top - 0.04, top + 0.04, h); // it runs on up inside the wall cloud, solid, to the base

    // Debris cloud: dirt and debris lofted by the corner flow. Below the condensation tip the core
    // fills with it: a column the width of the core (a skirt at the ground) that merges into the
    // funnel above, so a strong tornado reads as one wedge from the ground to the base.
    float dust = 0.0;
    float Rd = uTorC.x, topD = uTorC.y;
    if (uTorC.z > 0.0 && h < topD * 1.5 + 0.06) { // (its torn top reaches up to ~1.45 topD)
      float hd = clamp(h / max(topD, 1e-3), 0.0, 1.0);
      vec3 qd = vec3(relr.x, h - uTime * 0.03, relr.y);
      float bilD = texture(tNoise, qd * 3.0 + vec3(0.0, hd * 0.6, 0.0)).r; // billows, rising and turning
      float fineN = texture(tNoise, qd * 9.0).b;                           // torn edges
      // the core's width (with a skirt at the ground), or the funnel's where that is wider
      float rFun = torRadius(h);
      // Its top is torn and uneven (puffs thrown up to different heights round the vortex) and it
      // narrows and thins with height: with one top height and straight sides it was a flat drum.
      float big = texture(tNoise, vec3(cos(ang) * 0.35, uTime * 0.01, sin(ang) * 0.35) + vec3(relr.x, 0.0, relr.y) * 1.2).r;
      float topL = topD * (0.65 + 0.7 * big); // torn: puffs from 0.65 to 1.35 of it (v1.26)
      float hl = clamp(h / max(topL, 1e-3), 0.0, 1.5);
      float rc = max((Rd * 0.95 + Rd * 0.6 * exp(-h / (0.08 * Rd + 0.015))) * mix(1.0, 0.7, min(hl, 1.0)), rFun);
      float shapeD = clamp((1.0 - d / rc) * 2.0, 0.0, 1.0);
      // vertical streaks: debris carried up the spiralling flow
      float streak = texture(tNoise, vec3(cos(ang) * 0.5, h * 0.8 - uTime * 0.05, sin(ang) * 0.5)).g;
      float eroD = (1.0 - bilD) * 0.6 + (1.0 - fineN) * 0.25 + (streak - 0.5) * 0.2;
      eroD += 0.55 * uForm.y * (0.75 - texture(tNoise, vec3(cos(ang) * 1.1, h * 2.2 - uTime * 0.05, sin(ang) * 1.1)).b); // a young whirl is torn streaks, not a cone
      float colm = smoothstep(0.05, 0.4, shapeD + 0.15 - eroD * 0.8) * (1.0 - smoothstep(0.6, 1.1, hl + (bilD - 0.5) * 0.4));
      dust = uTorC.z * colm * mix(1.0, 0.55, smoothstep(0.0, 1.0, hl));
      // inflow streamers: spiral arms of dust converging on the core along the ground
      if (h < 0.08) {
        float lr = log(max(d, 1e-3) / Rd);
        float arm = 0.5 + 0.5 * sin(3.0 * atan(relr.y, relr.x) + 4.0 * lr);
        float sk = pow(arm, 10.0) * exp(-h / 0.012) * smoothstep(2.4 * Rd, 1.3 * Rd, d) * smoothstep(0.7 * Rd, 1.2 * Rd, d);
        dust = max(dust, uTorC.z * sk * (0.2 + 0.6 * bilD));
      }
    }
    // REND-31: the ground dust layer: dust the ground wind lifts round the tornado (the saltation
    // flux of the wind that scours), carried in the inflow layer. Spread through that layer it is
    // a third as dense as the converging column for the same flux; it is mixed higher where the
    // wind is stronger (up to 1.7 inflow depths at full flux, a third of one where it starts) and
    // broken by billows; it merges into the debris column toward the core.
    if (uGDustK.y > 0.0 && h < uGDustK.y * 2.4) {
      vec2 relG = en - torAxis(0.0);
      float g = groundDust(relG);
      if (g > 0.0) {
        float bl = texture(tNoise, vec3(relr.x, h - uTime * 0.03, relr.y) * 3.0).r;
        float topG = uGDustK.y * (0.3 + 1.4 * g) * (0.55 + 0.9 * bl);
        float brk = smoothstep(0.25, 0.75, 0.25 + 0.6 * bl + 0.3 * g);
        // plumes torn up to different heights and drawn out along the wind, not one smooth mound
        float pl = 0.45 * n + 0.55 * bil; // (from the noise already read for the funnel)
        topG *= 0.3 + 1.5 * smoothstep(0.3, 0.72, pl);
        brk *= smoothstep(0.22, 0.62, 0.55 * pl + 0.45 * nd);
        dust = max(dust, ${f1(RENDER.groundDust.share)} * g * brk * (1.0 - smoothstep(0.15 * topG, topG, h)));
      }
    }
    // Suction vortices (REND-20): each its own condensation tube, its radius at each height from
    // the sim's condensation rule (the parent's deficit plus its own), as the funnel's edge; and
    // a dust whirl at its foot rising to meet it
    if (uSubN > 0.5) {
      // (the funnel's profile heights, REND-29)
      bool inProf = h >= uFunZ.x && h <= uFunZ.y;
      float fy = profIdx(h);
      int j = int(min(floor(fy), ${(TUBE_LEVELS - 2).toFixed(1)}));
      float fj = fy - float(j);
      // each trails its foot (REND-25): turn the point back by the trail instead of each centre on
      float tw = uSubTwist * h;
      float ct = cos(tw), st = sin(tw);
      vec2 relT = vec2(ct * rel.x + st * rel.y, -st * rel.x + ct * rel.y);
      // under the funnel's easing (v1.29): at e of their distance from the axis
      float eH = mix(subE(j), subE(j + 1), fj);
      for (int k = 0; k < ${TUBE_MAX}; k++) {
        if (float(k) >= uSubN) break;
        vec4 sk = uSub[k];
        vec2 ck = sk.xy * eH;
        float dk = length(relT - ck);
        float rk = mix(subR(k * ${TUBE_LEVELS} + j), subR(k * ${TUBE_LEVELS} + j + 1), fj);
        // as the funnel's edge (v1.28, tubeCover): inside the funnel as soft as it in metres, so a
        // tube there adds nothing and only what a living vortex pushes past it shows; standing
        // apart from it, as soft as its own; in between, as much as it overlaps
        if (inProf && rk > 0.0) {
          float ink = clamp((r - (length(ck) - rk)) / (2.0 * rk), 0.0, 1.0);
          float wk = rk + (max(r, rk) - rk) * ink;
          float ek = rk + (edgeR - 1.0) * wk;
          float tubeN = 0.5;
          if (ink < 0.98 && dk < rk * 1.35 && dk > rk * 0.6) { // (only near its surface: that is all one sees)
            // ribbed and torn as the funnel is, turning about its own axis (smooth, they looked like plaited dough)
            vec2 rt = relT - ck; float at = atan(rt.y, rt.x) - h * 9.0 - uSpin * 2.0;
            tubeN = texture(tNoise, vec3(cos(at) * 0.34, h * 3.2 - uTime * 0.012 + float(k) * 0.37, sin(at) * 0.34)).g;
            ek *= 1.0 + (1.0 - ink) * ((tubeN - 0.5) * 0.5 + (nd - 0.5) * 0.22);
          }
          float before = cond;
          cond = max(cond, (1.0 - smoothstep(ek - ${f1(RENDER.funnelEdge)} * wk * edgeR, ek, dk)) * tipF);
          relief = mix(relief, clamp(0.82 + (tubeN - 0.5) * 1.9 + (nd - 0.5) * 0.5, 0.35, 1.2), (1.0 - ink) * smoothstep(0.0, 0.3, cond - before));
        }
        if (sk.z > 0.0 && h < sk.w * 1.4) {
          float hw = h / max(sk.w, 1e-3);
          float rw = 1.5 * uSubRc * (1.0 + 0.5 * hw);
          float dw = length(relT - sk.xy);
          float wk = clamp((1.0 - dw / rw) * 2.0, 0.0, 1.0) * (1.0 - smoothstep(0.7, 1.3, hw + (nd - 0.5) * 0.3));
          dust += sk.z * smoothstep(0.05, 0.5, wk - (1.0 - bil) * 0.3);
        }
      }
    }
    return vec3(cond, dust, relief);
  }
  vec2 funnelDens(vec3 p) { return funnelDens3(p).xy; }
`;

export const bakeTorDensFrag = /* glsl */ `
  ${COMMON}
  ${TOR_FUNCS}
  uniform float uLayerV;
  varying vec2 vUv;
  void main() {
    float h = uTorGrid.w * uLayerV;
    vec2 en = uTorGrid.xy + (vUv - 0.5) * 2.0 * uTorGrid.z;
    gl_FragColor = vec4(funnelDens(vec3(en.x, h, -en.y)), 0.0, 1.0);
  }
`;

/** Sun and sky transmittance through the tornado itself, per tornado-grid cell. */
export const bakeTorLightFrag = /* glsl */ `
  ${COMMON}
  ${TOR_FUNCS}
  uniform sampler3D tTor;
  uniform float uLayerV;
  varying vec2 vUv;
  void main() {
    float h = uTorGrid.w * uLayerV;
    vec2 en = uTorGrid.xy + (vUv - 0.5) * 2.0 * uTorGrid.z;
    vec3 p = vec3(en.x, h, -en.y);
    float cell = 2.0 * uTorGrid.z / ${TORGRID.n.toFixed(1)};
    float tau = 0.0, ls = cell * 0.7;
    vec3 lp = p;
    for (int i = 0; i < 20; i++) {
      lp += uSun * ls;
      vec3 u = toUVWTor(lp);
      if (!inTorGrid(u)) break;
      vec2 d = texture(tTor, u).rg;
      tau += (d.x * SIG_F + d.y * SIG_D) * ls;
      ls *= 1.15;
    }
    float tauU = 0.0;
    ls = cell * 0.7;
    lp = p;
    for (int i = 0; i < 12; i++) {
      lp.y += ls;
      vec3 u = toUVWTor(lp);
      if (!inTorGrid(u)) break;
      vec2 d = texture(tTor, u).rg;
      tauU += (d.x * SIG_F + d.y * SIG_D) * ls;
      ls *= 1.2;
    }
    gl_FragColor = vec4(exp(-tau * 0.5), exp(-tauU * 0.3), 0.0, 1.0);
  }
`;

export const volumeFrag = /* glsl */ `
  ${COMMON}
  ${DENS_SAMPLE}
  uniform sampler3D tLight, tLightF, tTor, tTorL;
  uniform sampler2D tDepth;
  uniform mat4 uInvProj, uCamWorld;
  uniform vec3 uCamPos;   // km
  // Temporal accumulation: last frame's result, reprojected with last frame's camera.
  uniform sampler2D tHist;
  uniform mat4 uPrevViewProj, uPrevViewProjG; // cloud (moves with the storm), what stands on the ground (STORM-31)
  uniform float uHistW, uFrame;
  uniform sampler2D tDepPrev; // last frame's scene distance (km) per low-res pixel (depthKmFrag)
  uniform float uDepPrevOn;
  uniform vec4 uDbgV; // debug: x step scale, y rain scale, z 1 = no erosion
  uniform float uLogFar; // > 0: the scene used a logarithmic depth buffer, log2(far + 1)
  uniform vec3 uFogVol;     // the host scene's fog colour (already scaled by its exposure)
  uniform vec2 uFogVolKm;   // its linear fog near, far (km); far = 0: no host fog, use our own haze
  // Checkerboard (STORM-18): x 1 = on (this pass draws a half-width target), y the frame's parity,
  // zw the cloud layer's size (pixels)
  uniform vec4 uCheck;
  varying vec2 vUv;
  const float SIG_C = 22.0; // 1/km, eroded cloud
  ${CHECK_GLSL}
  ${HISTORY_GLSL}
  ${EDGE_GLSL}

  ${TOR_FUNCS}
  // ray interval through the tornado's bounding cylinder (t0 > t1 if missed)
  vec2 torHit(vec3 ro, vec3 rd) {
    if (uTorB.w < 0.5) return vec2(1e9, -1e9);
    vec2 c2 = mix(uTorA.xy, vec2(0.0), 0.5);
    float R = max(uTorB.y, uTorC.x * 3.3) + 0.5 * length(uTorA.xy) + 0.75 * uTorA.w + 0.08 + length(uForm.zw) + 0.05 * uForm.y;
    vec2 o = vec2(ro.x, -ro.z) - c2, dd = vec2(rd.x, -rd.z);
    float a = dot(dd, dd), b = dot(o, dd), cc = dot(o, o) - R * R;
    float disc = b * b - a * cc;
    if (disc < 0.0 || a < 1e-8) return vec2(1e9, -1e9);
    float sq = sqrt(disc);
    vec2 tc = vec2((-b - sq) / a, (-b + sq) / a);
    float topH = uTorA.z + 0.05;
    vec2 ty = rd.y != 0.0 ? vec2((0.0 - ro.y) / rd.y, (topH - ro.y) / rd.y) : vec2(-1e9, 1e9);
    ty = vec2(min(ty.x, ty.y), max(ty.x, ty.y));
    return vec2(max(tc.x, ty.x), min(tc.y, ty.y));
  }

  vec2 boxHit(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
    vec3 inv = 1.0 / rd;
    vec3 t0 = (bmin - ro) * inv, t1 = (bmax - ro) * inv;
    vec3 tmin = min(t0, t1), tmax = max(t0, t1);
    return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
  }

  void main() {
    // the layer's pixel this ray traces: itself, or with the checkerboard on, the traced one of
    // its pair (the march draws a half-width target)
    vec2 fragXY = gl_FragCoord.xy;
    vec2 uv = vUv;
    if (uCheck.x > 0.5) {
      ivec2 hp = ivec2(gl_FragCoord.xy);
      fragXY = vec2(float(ckTracedX(hp.x, hp.y, int(uCheck.y))) + 0.5, gl_FragCoord.y);
      uv = fragXY / uCheck.zw;
    }
    vec2 ndc = uv * 2.0 - 1.0;
    vec4 vp = uInvProj * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(mat3(uCamWorld) * normalize(vp.xyz / vp.w));
    vec3 ro = uCamPos;

    float dpt = texture(tDepth, uv).x;
    float sceneT = 1e9;
    if (dpt < 1.0) {
      if (uLogFar > 0.0) {
        float w = exp2(dpt * uLogFar) - 1.0; // view-space depth, m
        vec3 vd = normalize(vp.xyz / vp.w);
        sceneT = w / max(-vd.z, 1e-4) / 1000.0;
      } else {
        vec4 sp = uInvProj * vec4(ndc, dpt * 2.0 - 1.0, 1.0);
        sceneT = length(sp.xyz / sp.w) / 1000.0;
      }
    }
    if (dpt >= 1.0 && rd.y < 0.0) sceneT = -ro.y / rd.y; // past the edge of the drawn ground
    vec2 bt = boxHit(ro, rd, vec3(GRID_EN.x, 0.0, -(GRID_EN.y + GRID_EN.w)), vec3(GRID_EN.x + GRID_EN.z, HTOP, -GRID_EN.y));
    float t = max(bt.x, 0.0);
    float tEnd = min(bt.y, sceneT);

    vec3 col = vec3(0.0);
    float T = 1.0;
    float dSum = 0.0, wSum = 0.0; // opacity-weighted distance, for reprojection
    float torSeen = 0.0;          // how much of this pixel is tornado (spins: keep less history)
    if (tEnd > t) {
      // interleaved-gradient noise, shifted by the golden ratio each frame so the
      // accumulated frames sample different step offsets
      // (a white-noise hash, not interleaved gradient noise: IGN's built-in diagonal structure,
      // blown up by the low-resolution volume, hatched the towers' sunlit faces from afar)
      float jitter = fract(fract(sin(dot(fragXY, vec2(12.9898, 78.233))) * 43758.5453) + uFrame * 0.6180339);
      float cosT = dot(rd, uSun);
      float g1 = 0.6, g2 = -0.25;
      float hg1 = (1.0 - g1*g1) / pow(1.0 + g1*g1 - 2.0*g1*cosT, 1.5);
      float hg2 = (1.0 - g2*g2) / pow(1.0 + g2*g2 - 2.0*g2*cosT, 1.5);
      float phase = mix(hg2, hg1, 0.6) / 12.566 * 5.0;
      if (uDbgV.w > 1.5) phase = 5.0 / 12.566; // debug: isotropic (no silver lining)
      vec3 sunCol = vec3(1.0, 0.9, 0.78) * 3.2;
      float phaseM = min(mix(hg2, hg1, 0.42) / 12.566 * 3.3, 1.25);
      vec2 th = torHit(ro, rd);
      float dt = clamp(0.008 * t, 0.03, 0.5);
      t += dt * jitter;
      float lastSig = 0.0, stepSig = 0.0;
      float skip = 0.0; // the last step's length, if it went through clear air (STORM-33)
      vec3 lastL = vec3(0.0);
      vec2 leanAt = vec2(0.0); float leanT = -1e6; // the wind's lean, read every 2 km along the ray (it varies over 40 km)
      for (int i = 0; i < 320; i++) {
        if (t > tEnd || T < 0.02) break;
        float deep = 2.2 - 1.2 * T; // (longer steps the less there is left to see, STORM-33)
        float budget = 1.0 + 3.0 * smoothstep(240.0, 320.0, float(i)); // stretch steps as the budget runs out
        vec3 p = ro + rd * t;
        bool inTor = t >= th.x && t <= th.y;
        dt = clamp(0.008 * t, 0.03, 0.5) * uDbgV.x;
        // in dense cloud and rain, keep each step's optical depth under ~0.6: long steps through the
        // rain-laden body showed their boundaries as faint arcs (horizontal stripes on its sides)
        if (stepSig > 0.0 && uDbgV.w < 0.5) dt = min(dt, max(0.6 * deep / stepSig, 0.02));
        // fine steps near the tornado: about a pixel's footprint, never coarser than r0/3
        if (inTor) {
          // distance-based stepping: fine only close to the funnel or dust surface
          float cell = 2.0 * uTorGrid.z / ${TORGRID.n.toFixed(1)};
          // one minimum step and distances that change smoothly with height: any step-size rule
          // that switches at a fixed height draws a horizontal line through the tornado
          float fineMin = clamp(max(t * 0.0012, cell * 0.8), 0.004, 0.05);
          fineMin *= 1.0 + 2.5 * smoothstep(uFunZ.y + 0.02, uFunZ.y + 0.2, p.y); // (up inside the wall cloud its edge can't be seen)
          float yy = clamp(p.y / uTorA.z, 0.0, 1.0);
          vec2 en = vec2(p.x, -p.z);
          float dAx = length(en - torAxis(yy));
          float ds = dAx - torRadius(p.y + uForm.x) * 1.4 - 0.02;
          if (uTorC.z > 0.0) {
            // distance to the debris cloud: wide skirt low down, narrower above, nothing above its top
            float rD = uTorC.x * mix(3.3, 2.0, smoothstep(0.03, 0.15, p.y));
            ds = min(ds, max(dAx - rD, p.y - (uTorC.y * 1.5 + 0.06)));
          }
          dt = clamp(ds * 0.8, fineMin, dt);
        }
        vec3 uvw = toUVW(p);
        vec3 fu = toUVWFine(p);
        // weight of the fine grid: 1 well inside its box, fading to 0 over the last ~1 km at its
        // walls and the last 0.5 km under its top, so the two grids blend instead of meeting at a
        // straight edge
        float wF = 0.0;
        if (uUseFine > 0.5 && inFine(fu)) {
          vec2 m = min(fu.xy, 1.0 - fu.xy);
          wF = smoothstep(0.0, 0.07, min(m.x, m.y)) * (1.0 - smoothstep(0.9, 0.995, fu.z));
          // the fine grid is for the low features (wall cloud, base, tail cloud, inflow band); higher
          // up it resolved gaps the coarse grid blurs shut, and its box walls cut them out as windows
          wF *= 1.0 - smoothstep(uBaseH + 1.2, uBaseH + 2.0, p.y);
        }
        bool fine = wF > 0.5;
        vec2 d; float dLam; // (cloud and rain; how laminar)
        if (wF >= 0.999) { vec3 dv = texture(tDensF, fu).rgb; d = dv.rg; dLam = dv.b; } // wall cloud etc. are baked in here
        else {
          vec3 dv = texture(tDens, uvw).rgb; d = dv.rg; dLam = dv.b;
          if (wF > 0.0) d = mix(vec2(max(d.r, 0.0), d.g), texture(tDensF, fu).rg, wF);
        }
        float cloud = max(d.r, 0.0);
        float rain = d.g * uDbgV.y;
        vec2 fd = vec2(0.0);
        vec3 tu = vec3(-1.0);
        float torTex = 0.5;
        if (inTor) {
          tu = toUVWTor(p);
          // the baked grid says where the tornado is (cheap); there, draw it at full detail
          if (inTorGrid(tu)) {
            vec2 fb = texture(tTor, tu).rg;
            if (fb.x + fb.y > 0.0005) { vec3 f3 = funnelDens3(p); fd = f3.xy; torTex = f3.z; }
          }
        }
        if (cloud + rain + fd.x + fd.y < 0.002) {
          // empty: the coarse grid is zero here, skip ahead (but stay fine near the base)
          stepSig = 0.0;
          float step = inTor ? dt : (fine ? dt * 1.5 : (p.y > uBaseH + 0.6 ? max(dt * 2.5, 0.35) : dt * 2.0));
          step *= budget;
          // each skip a random length (0.5-1.5x, a new value every step and frame): with the start
          // jitter covering only one normal step, rays skipping into the cloud's underside all
          // entered at the same depths and drew faint arcs; varied, the smoothing averages them out
          if (!inTor) step *= 0.5 + fract(jitter + float(i) * 0.6180339);
          if (t < th.x && t + step > th.x) step = th.x - t + 1e-4; // don't jump over the tornado
          t += step;
          skip = step;
          continue;
        }
        // out of a long skip through clear air: back to the cloud's edge, to start there (STORM-33)
        if (skip > 0.1 && !inTor) {
          t = cloudEdge(ro, rd, t, skip);
          skip = 0.0;
          continue;
        }
        skip = 0.0;
        // rain alone, clear of the ground, is smooth over a kilometre: longer steps, each a different length
        bool rainOnly = cloud < 0.002 && fd.x + fd.y < 0.0005, wet = rainOnly && !inTor;
        vec2 fe0 = vec2(0.0), fe1 = vec2(0.0); float few = -1.0; // the flow's two frames here, once worked out
        if (wet) dt = min(dt * (p.y > uBaseH + 0.6 ? 2.6 : 1.7), 0.7) * (0.7 + 0.6 * fract(jitter + float(i) * 0.6180339));
        float mott = 1.0, lump = 0.5, nearW = 0.0;
        vec4 fine4 = vec4(0.5);
        if (cloud > 0.0) {
          float cov0 = cloud;
          vec2 e0, e1; float w0;
          flowFramesT(vec2(p.x, -p.z), p.y, 44.0, e0, e1, w0); fe0 = e0; fe1 = e1; few = w0;
          vec3 q0 = vec3(e0.x, p.y - uTime * 0.004, e0.y), q1 = vec3(e1.x, p.y - uTime * 0.004, e1.y);
          // Billowy erosion on the convective towers; smooth, fibrous edges on the anvil.
          float aloft = smoothstep(8.8, 10.0, p.y) * smoothstep(3.0, 6.0, length(vec2(p.x, -p.z) - towerAxis(p.y)));
          // parcel mode: the laminar cloud (base, beaver tail, rain cloud, anvil) gets the anvil's
          // smooth, fibrous texture, not the towers' billows
          aloft = max(aloft, dLam);
          // decay: the whole storm glaciates, its crisp cauliflower turning soft and fibrous
          aloft = max(aloft, 0.75 * uDecay * smoothstep(uBaseH + 0.8, uBaseH + 2.0, p.y));
          // the precipitation-laden body over the core is glaciated, sinking cloud: soft and fibrous
          // like the anvil, not cauliflowered like the rising towers
          // Its own texture, not the anvil's: the anvil's horizontal fibres on these tall sides read
          // as draped fabric, and smeared into horizontal stripes as they drifted. Larger, softer,
          // rounder lumps, eroded less.
          float soft = smoothstep(0.03, 0.3, rain) * smoothstep(uBaseH + 1.0, uBaseH + 2.5, p.y) * (1.0 - aloft);
          // Within it, the rain falling out shows as soft streaks: curtains slanting with the wind,
          // denser and thinner, fading out up where the cloud is mostly ice.
          {
            float pc = smoothstep(0.03, 0.3, rain) * smoothstep(uBaseH + 0.3, uBaseH + 0.9, p.y) * (1.0 - smoothstep(4.5, 7.0, p.y));
            if (pc > 0.0) {
              vec2 q = vec2(p.x, -p.z) - vec2(0.18, 0.08) * p.y;
              float sk = texture(tNoise, vec3(q.x / 1.1, p.y / 7.0 + uTime * 0.003, q.y / 1.1)).g;
              cloud *= mix(1.0, 0.45 + 0.9 * sk, pc * 0.8);
            }
          }
          // erosion scale blends with the grid weight: switching it at a threshold cut the fine
          // box's outline into the cloud as a bright window
          // (parcel mode: one texture in both grids, or the fine box showed as a patch of finer grain)
          float sc = mix(mix(1.5, 4.0, aloft), 3.2, soft);
          vec4 nz = fblend4(texture(tNoise, q0 / sc), texture(tNoise, q1 / sc), w0);
          float det = mix(nz.b, nz.g, aloft);
          {
            // both billow channels of the read already made: lumps on lumps
            det = mix(0.55 * nz.r + 0.45 * nz.b, nz.g, 0.75 * aloft);
            nearW = T > 0.25 ? 1.0 - smoothstep(4.5, 8.5, t) : 0.0; // (nothing to see behind what already hides it)
            if (nearW > 0.0) {
              vec2 n0, n1; float nw;
              n0 = e0; n1 = e1; nw = w0;
              vec3 s0 = vec3(n0.x, p.y - uTime * 0.004, n0.y), s1 = vec3(n1.x, p.y - uTime * 0.004, n1.y);
              vec4 fz = nw > 0.5 ? texture(tNoise, s0 / 0.42) : texture(tNoise, s1 / 0.42);
              vec4 fy = nw > 0.5 ? texture(tNoise, s1 / 0.42) : texture(tNoise, s0 / 0.42);
              fine4 = fblend4(nw > 0.5 ? fz : fy, nw > 0.5 ? fy : fz, nw);
              det = mix(det, 0.5 * det + 0.5 * (0.6 * fine4.r + 0.4 * fine4.b), nearW * (1.0 - 0.45 * aloft));
            }
            // (far off the lumps are smaller than a pixel: drawn, they made the towers woolly)
            float farK = smoothstep(14.0, 34.0, t);
            det = mix(det, mix(0.5 * nz.r + 0.5 * nz.g, nz.g, aloft), farK);
            // (from ~6 km on only the broad lumps shade: fine ones, seen at a slant on a curved side, drew hairlines)
            float midK = smoothstep(4.0, 9.0, t);
            det = mix(det, mix(nz.r, nz.g, aloft), 0.2 * midK);
            lump = mix(det, 0.52, midK);
          }
          // erode mostly at the edges (low coarse coverage), keep cores solid
          float ero = (1.0 - det) * mix(0.6, 0.4, aloft) * mix(1.0, 0.55, soft) * (1.0 - 0.7 * smoothstep(0.5, 1.0, cloud));
          // parcel mode: the fine erosion was a speckle all over the towers; the lobes come from the bake
          // (only where the cloud is thin: eroding solid faces pitted them with dark holes)
          ero *= 1.25 * (1.0 - smoothstep(0.3, 0.95, cov0));
          ero *= 1.0 - 0.25 * smoothstep(uBaseH, uBaseH - 0.35, p.y);
          if (uDbgV.z > 0.5) ero = 0.0;
          cloud = clamp((cloud - ero) / (1.0 - ero), 0.0, 1.0);
        }
        // Mottling: thicker and thinner patches of the low base, the wall cloud AND the funnel, in
        // the same flow-carried texture, so the circulation shows even where the cloud is solid,
        // and the funnel and the wall cloud it enters share one shading (no seam at the base).
        // (not in parcel mode: there it cut a 7 km disc into the base; the parcels carry their own texture)
        // (parcel mode: faded out between 4 and 9 km instead of ending at 7 km, where its hard edge
        // drew a disc in the base. Without it the base seen from below was a featureless ceiling
        // with no sign of the rotation over you.)
        // It is what you see from underneath: fading out with distance from the camera (from 12 km
        // away it turned the base's edge into a speckled band), and gentler than the original's.
        // Parcel mode: over the base, the wall cloud AND the lower updraft (to ~3 km above the base),
        // fading out gradually with height. Cut off at 0.4 km above the base it drew a hard-edged
        // textured band, smooth cloud right above it.
        float mottW = smoothstep(9.0, 4.0, length(vec2(p.x, -p.z))) * (1.0 - smoothstep(6.0, 10.5, t))
            * (1.0 - smoothstep(uBaseH + 0.8, uBaseH + 3.0 + 3.0 * smoothstep(0.5, 1.0, uStriation), p.y));
        if (T < 0.2 && fd.x < 0.0005) mottW = 0.0;
        if (mottW > 0.0 && (cloud > 0.0 || fd.x > 0.0)) {
          vec2 m0, m1; float mw;
          if (few >= 0.0) { m0 = fe0; m1 = fe1; mw = few; } else flowFramesT(vec2(p.x, -p.z), p.y, 44.0, m0, m1, mw);
          vec3 r0 = vec3(m0.x, p.y - uTime * 0.004, m0.y), r1 = vec3(m1.x, p.y - uTime * 0.004, m1.y);
          float mn = nearW > 0.5 ? fine4.g : fblend(texture(tNoise, r0 / 0.6).g, texture(tNoise, r1 / 0.6).g, mw);
          float mr = fblend(texture(tNoise, r0 / 1.6).r, texture(tNoise, r1 / 1.6).r, mw);
          mott = mix(0.3, 1.6, smoothstep(0.3, 0.7, 0.6 * mn + 0.4 * mr));
          // smooth striations curving round the mesocyclone (the rotating base's laminar bands)
          float st = striation(vec2(p.x, -p.z), p.y);
          // broken along their length into clumps the wind carries round (even bands turn unseen)
          st = mix(st, 1.15 * smoothstep(0.32, 0.66, mr) - 0.08, 0.6 * smoothstep(3.4, 1.8, length(vec2(p.x, -p.z))));
          mott *= mix(0.6, 1.35, smoothstep(0.3, 0.7, st));
          // the funnel's own relief carries most of its texture: keep the mottling gentler there
          mott = mix(mott, mix(1.0, mott, 0.5), smoothstep(0.0, 0.4, fd.x));
          // parcel mode: about half the contrast (roughness, not stripes)
          // (a strongly striated (LP) updraft: its bands stand out, to ~6 km above the base)
          mott = mix(1.0, mott, (0.45 + 0.45 * smoothstep(0.5, 1.0, uStriation)) * mottW);
        }
        if (rain > 0.0) {
          vec2 en = vec2(p.x, -p.z);
          // shafts slant with the storm's own wind (STORM-36)
          if (t - leanT > 2.0) { leanAt = texture(tLean, en / ${f1(STORM_LOOK.leanMap.size)} + 0.5).rg; leanT = t; }
          vec2 q = en + leanAt * p.y * (1.0 - 0.3 * min(p.y, 1.4));
          // Shafts and streaks in one lookup: curtains ~1.2 km across and ~3 km tall that fall at about
          // the drops' speed (8 m/s) and drift sideways with the low-level wind, so the rain is seen
          // coming down. (The 2.5 x 9 km shafts before were too smooth vertically for their fall to
          // show; an extra streak layer on top cost 12-26 % of the frame rate looking into rain.)
          vec2 qs = q - vec2(0.003, 0.0015) * uTime;
          vec4 rn = texture(tNoise, vec3(qs.x / 1.2, (p.y + uTime * 0.008) / 7.0, qs.y / 1.2));
          rain *= mix(0.12 + 1.75 * smoothstep(0.33, 0.67, 0.7 * rn.g + 0.3 * rn.b), 1.0, 0.65 * smoothstep(12.0, 30.0, t)); // (far off, streaks finer than the picture can hold)
        }
        // the funnel is cloud too: denser, but lit and coloured the same way
        float cloudSig = max(cloud * SIG_C, fd.x * SIG_F);
        float dust = fd.y;
        float sig = cloudSig + rain + dust * SIG_D;
        if (sig > 0.0005) {
          vec2 lt = wF >= 0.999 ? texture(tLightF, fu).rg
                  : (wF > 0.0 ? mix(texture(tLight, uvw).rg, texture(tLightF, fu).rg, wF) : texture(tLight, uvw).rg);
          float skyRaw;
          if (rainOnly || (T < 0.3 && fd.x + fd.y < 0.0005)) skyRaw = texture(tSky, toUVW(p + vec3(0.0, 0.6, 0.0))).r; // (no cloud here to shade itself)
          else
          // Parcel mode: the first ~450 m toward the sun (and 250 m up for the skylight) measured here,
          // the baked grid only beyond. Read at the sample itself, a sunlit wall fell at a different
          // depth in each 500 m light voxel (1 km for the skylight), so interpolating between a lit
          // voxel outside the cloud and a dark one inside striped the towers in vertical bands, and
          // blocky patches, one voxel wide, all over them from afar.
          {
            if (fd.x > 0.0005) {
              // light spreads inside cloud, so the storm's shadow ends on the funnel over ~250 m, broken by its
              // ribs, not along a level line
              vec3 pq = p + uSun * 0.1 + vec3(0.0, 0.12 * (torTex - 0.95), 0.0);
              float a = 0.0;
              for (int k = -1; k < 2; k++) a += texture(tLightF, toUVWFine(pq + vec3(0.0, 0.13 * float(k), 0.0))).r;
              lt.r = a / 3.0;
            } else {
            float n1 = sampleDens(p + uSun * 0.12).r, n2 = sampleDens(p + uSun * 0.32).r;
            vec3 pf = p + uSun * 0.45;
            vec3 ff = toUVWFine(pf);
            float ltFar = (uUseFine > 0.5 && inFine(ff)) ? texture(tLightF, ff).r : texture(tLight, toUVW(pf)).r;
            lt.r = exp(-(n1 * 0.22 + n2 * 0.23) * 20.0) * ltFar;
            }
            float nu = sampleDens(p + vec3(0.0, 0.25, 0.0)).r;
            skyRaw = texture(tSky, toUVW(p + vec3(0.0, 0.6, 0.0))).r * exp(-nu * 20.0 * 0.4 * 0.18);
          }
          float sunT = lt.r * mix(1.0, mott, 0.5), ambT = skyRaw * mott;
          if (uDbgV.w > 0.5 && uDbgV.w < 1.5) sunT = 0.0; // debug: no direct sun
          if (uDbgV.w > 3.5 && uDbgV.w < 4.5) ambT = 0.0; // debug: no skylight
          if (fd.x + fd.y > 0.0) {
            // the tornado's own shadow on itself, baked with its density this frame
            vec2 tl = texture(tTorL, tu).rg;
            // relief from its own billows: lumps lit on one side, shadowed on the other, turning
            // with the vortex (what makes it read as cloud rather than a smooth shell)
            sunT *= tl.r * torTex;
            ambT *= tl.g * mix(0.55, 1.25, clamp(torTex / 1.4, 0.0, 1.0));
            if (fd.x > 0.0) {
              // deep under the wall cloud, in its shade: as grey as it at the top, brightening over the 350 m below
              // (the shade's edge slants with the sun and is broken by the cloud's lumps; a forming funnel is thin and greyer)
              float lit = smoothstep(0.03, 0.42, uFunZ.y - p.y + 0.10 * (torTex - 0.95) + 0.25 * dot(vec2(p.x, -p.z) - uTorA.xy, normalize(vec2(uSun.x, -uSun.z) + 1e-5)));
              sunT *= mix(1.0, mix(0.16, 0.74, lit) * (1.0 - 0.35 * uForm.y), clamp(fd.x * 4.0, 0.0, 1.0));
              ambT *= mix(1.0, mix(0.6, 1.0, lit), clamp(fd.x * 4.0, 0.0, 1.0));
            }
          }
          float hf = smoothstep(0.0, 11.0, p.y);
          vec3 sky = mix(vec3(0.16, 0.19, 0.24), vec3(0.42, 0.52, 0.68), hf);
          // under the base, light comes in sideways from the bright horizon beyond the storm
          vec3 horizon = vec3(0.4, 0.39, 0.38) * (1.0 - smoothstep(0.3, 3.0, p.y));
          // single scattering follows the phase function; the multiple-scattering fill is isotropic
          // (forward-peaking it made thick cloud glow when looking toward the sun)
          vec3 cloudL0 = sunCol * (phase * sunT + 0.07 * sqrt(sunT)) + sky * (0.12 + 0.88 * ambT);
          vec3 sideCol = vec3(0.0);
          {
            // light that has scattered several times: each order spreads wider and gets deeper
            float ms = phaseM * sunT + 0.11 * sqrt(sunT) + 0.045 * sqrt(sqrt(sqrt(sunT)));
            // creases between the lumps get less light than their crowns
            float cre = mix(1.0, mix(0.62, 1.3, smoothstep(0.25, 0.75, lump)), 1.0 - 0.6 * smoothstep(0.0, 0.3, fd.x));
            // (the funnel keeps the light it has now)
            float fun = smoothstep(0.0, 0.25, fd.x);
            fun *= 1.0 - smoothstep(uFunZ.y - 0.35, uFunZ.y - 0.02, p.y); // its top is lit as the cloud it hangs from
            cloudL0 = mix(sunCol * ms * mix(1.0, cre, 0.85) + sky * (0.14 + 0.86 * ambT) * cre, cloudL0, fun);
            // the bright horizon beyond the storm lights its underside from the side
            float low = 1.0 - smoothstep(uBaseH + 0.6, uBaseH + 3.2, p.y);
            sideCol = vec3(0.50, 0.46, 0.41) * lt.g * low * cre * 0.27 * (1.0 - 0.6 * fun);
          }
          // a little side light from the bright horizon (not added up for cloud hanging below the
          // base: a wall cloud sits deep under the storm, in its shadow, with rain round it)
          vec3 cloudL = cloudL0 + horizon * 0.06 * mott + sideCol * mix(1.0, mott, 0.7);
          // Rain is lit mostly from the side (daylight under the base from beyond the storm) and from
          // above through the cloud. Inside a big heavy core that side light has crossed kilometres
          // of rain and is gone, so the core is dark; light rain downstream, with little rain round
          // it, stays lit and greyer. The side light is cut by the rain round the point: the echo
          // averaged over ~1.5 km, over a ~0.8 km mean depth to the curtain's edge. Raindrops absorb
          // almost nothing and scatter strongly forward (g ~ 0.85), so light diffuses in rather than
          // being cut off: diffuse transmission 1 / (1 + 0.75 (1 - g) tau), not exp(-tau) (which
          // turned the core near-black).
          vec3 rainL = vec3(0.0);
          if (rain > 0.02 * sig) { // (not where cloud or funnel is fifty times denser)
          vec2 enr = vec2(p.x, -p.z);
          vec2 aside = (i & 1) == 0 ? vec2(1.5, 0.0) : vec2(0.0, 1.5);
          float Pbar = 0.5 * (precipAt(enr + aside) + precipAt(enr - aside)); // (two of the four, turn about)
          float side = 1.0 / (1.0 + 0.75 * (1.0 - 0.85) * rainSigma(Pbar) * 0.8);
          rainL = (sunCol * sunT * 0.1 + sky * (0.2 + 0.8 * ambT) * mix(0.45, 1.0, side) + horizon * 0.5 * side) * vec3(0.42, 0.46, 0.52);
          // parcel mode: under a storm the rain gets little light (the storm above takes the sky, the
          // rain round it the horizon), so a core reads as a dark blue-grey wall; lit as before it
          // matched the haze behind it and read as faint mist although it was opaque
          rainL *= mix(0.45, 0.8, side) * mix(0.7, 1.0, ambT);
          // drops absorb almost nothing: a core is dim, not black
          rainL += vec3(0.008, 0.0105, 0.013) + vec3(0.30, 0.29, 0.27) * lt.g * 0.03 * side;
          // Hail: the largest stones fall nearest the updraft, on the core's southern edge. Large ice
          // scatters more and absorbs less than rain, so that shaft reads paler, and, lit by light
          // that has crossed the deep storm, greenish.
          {
            vec2 hc = mix(uCoreP, uUp, 0.45), dh = vec2(p.x, -p.z) - hc;
            rainL *= mix(vec3(1.0), vec3(1.1, 1.2, 1.02), exp(-dot(dh, dh) / 2.5)); // a hint, not a green wall
          }
          }
          // dust: brown-grey, darker and redder low down where the soil and debris are thickest. A
          // lofted dust cloud scatters nearly as well as cloud (single-scatter albedo ~0.9): it reads
          // lighter than the storm's dark underside, not as dark soil (tinted 0.42-0.5 it vanished
          // against it once it was no longer blended to the cloud's colour with height)
          vec3 dustL = (sunCol * sunT * phase * 0.6 + sky * (0.3 + 0.7 * ambT) + horizon * 0.25) * mix(vec3(0.74, 0.6, 0.45), vec3(0.8, 0.72, 0.62), smoothstep(0.0, 0.5, p.y));
          // The funnel is the same condensate as the wall cloud it hangs from: one lighting rule for
          // both. Its darker look comes from its own depth and self-shadow, not a separate tint.
          // The funnel is lit mostly by side light from the horizon under the storm, so its billow
          // relief has to shade all of its light, not only the (nearly absent) direct sun.
          float tShade = (fd.x + fd.y > 0.0) ? mix(0.62, 1.2, clamp(torTex / 1.4, 0.0, 1.0)) : 1.0;
          // relief applies to everything inside the funnel's footprint (wall cloud included),
          // fading in with the funnel's density rather than switching on with the cloud mix
          vec3 cL = cloudL * mix(1.0, tShade, smoothstep(0.0, 0.35, fd.x));
          // (debris is soil all the way up: blended to the cloud's colour with height, its top
          // glowed white like a pillow under the funnel)
          vec3 dL = dustL * tShade;
          vec3 L = (cL * cloudSig + rainL * rain + dL * dust * SIG_D) / sig;
          if (uDbgV.w > 2.5 && uDbgV.w < 3.5) L = vec3(sunT * 0.3, ambT * 0.3, 0.0); // debug: the baked light (red sun, green sky)
          if (uDbgV.w > 4.5) L = vec3(0.25); // debug: density only (flat grey, no lighting)
          // aerial perspective: the same fog the host scene puts on its ground, so cloud and ground
          // at the same distance fade together (otherwise they separate into hard layers)
          if (uFogVolKm.y > 0.0) L = mix(L, uFogVol, clamp((t - uFogVolKm.x) / (uFogVolKm.y - uFogVolKm.x), 0.0, 1.0));
          else L = mix(L, vec3(0.55, 0.60, 0.66), 1.0 - exp(-t / 180.0));
          if (!inTor) dt = cappedStep(dt, sig / deep); // (the first step in cloud too, STORM-33)
          float a = exp(-sig * dt);
          lastSig = sig;
          stepSig = sig;
          lastL = L;
          col += T * L * (1.0 - a);
          torSeen += T * (1.0 - a) * (fd.x * SIG_F + fd.y * SIG_D) / sig;
          dSum += T * (1.0 - a) * t;
          wSum += T * (1.0 - a);
          T *= a;
        }
        t += dt * budget;
      }
      // Out of steps before the end of the ray: the rest is not empty. Carry on at the last
      // density seen (otherwise light from behind, the sun above all, leaks through a funnel).
      if (t < tEnd && T > 0.01 && lastSig > 0.0) {
        float a = exp(-lastSig * min(tEnd - t, 3.0));
        col += T * lastL * (1.0 - a);
        T *= a;
      }
    }
    // Stopping at 1 % left is fine for the sky, but not for the sun (40x brighter): a ray that
    // nearly ran opaque is opaque.
    T = T < 0.02 ? 0.0 : T;
    vec4 cur = vec4(col, T);
    // Reproject the point this pixel mostly shows into last frame's view and blend.
    // (A pixel that mostly shows the town goes by the town, which doesn't move with the storm.)
    bool onScene = sceneT < 1e8 && wSum < 0.5;
    float D = onScene ? sceneT : wSum > 0.02 ? dSum / wSum : min(tEnd, 150.0);
    vec4 pc = (onScene ? uPrevViewProjG : uPrevViewProj) * vec4((ro + rd * D) * 1000.0, 1.0);
    vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
    float w = uHistW * (1.0 - 0.7 * clamp(torSeen * 2.0, 0.0, 1.0));
    if (pc.w <= 0.0 || any(lessThan(puv, vec2(0.0))) || any(greaterThan(puv, vec2(1.0)))) w = 0.0;
    // no history where what the ray stops at changed (a debris piece flew in or out of this
    // pixel): blended, the hole it cut in the cloud last frame lingered as a trail behind it
    vec4 hist = cur;
    if (w > 0.0 && uDepPrevOn > 0.5) {
      float seen;
      hist = historyAt(tHist, tDepPrev, puv, min(sceneT, 1e4), seen);
      if (seen <= 0.0) w = 0.0;
    }
    // limit how far history may differ (keeps moving edges from ghosting)
    hist = clamp(hist, cur - vec4(0.2, 0.2, 0.2, 0.15), cur + vec4(0.2, 0.2, 0.2, 0.15));
    gl_FragColor = mix(cur, hist, w);
  }
`;

/** The checkerboard's resolve (Spec 11 v1.6, STORM-18): the whole cloud layer from the march's
 *  half-width target. A traced pixel is taken as the march left it (already blended with its
 *  history); an untraced one from last frame's layer, reprojected, and held within the range of its
 *  traced neighbours (their mean where there is no history). Only pixels that saw the same thing count,
 *  by their distance (STORM-31). The reprojection distance is the
 *  scene's where the ray hits it, else 50 km: a turn reprojects exactly at any distance, and the
 *  camera's own motion moves far cloud by a fraction of a pixel; the clamp catches the rest. */
export const resolveFrag = /* glsl */ `
  uniform sampler2D tHalf, tHist, tDepth, tDepPrev;
  uniform vec4 uCheck; // x on, y parity, zw the layer's size (pixels)
  uniform mat4 uInvProj, uCamWorld, uPrevViewProj, uPrevViewProjG;
  uniform vec3 uCamPos; // km, storm frame
  uniform float uLogFar, uHistOn;
  varying vec2 vUv;
  ${CHECK_GLSL}
  ${HISTORY_GLSL}
  // the ray through the layer's pixel p, and the distance to what it hits (km; 1e4: the sky), as in depthKmFrag
  float sceneKm(ivec2 p, out vec3 rd) {
    vec2 uv = (vec2(p) + 0.5) / uCheck.zw;
    vec4 vp = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
    vec3 vd = normalize(vp.xyz / vp.w);
    rd = normalize(mat3(uCamWorld) * vd);
    float dpt = texture(tDepth, uv).x;
    float d = 1e4;
    if (dpt < 1.0) d = (exp2(dpt * uLogFar) - 1.0) / max(-vd.z, 1e-4) / 1000.0;
    else if (rd.y < 0.0) d = -uCamPos.y / rd.y;
    return min(d, 1e4);
  }
  vec4 traced(ivec2 p) { return texelFetch(tHalf, ivec2(p.x >> 1, p.y), 0); }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    int par = int(uCheck.y);
    if (ckIsTraced(p, par)) { gl_FragColor = traced(p); return; }
    ivec2 size = ivec2(uCheck.zw);
    vec3 rd, rq;
    float d = sceneKm(p, rd);
    vec4 mn = vec4(1e9), mx = vec4(-1e9), sum = vec4(0.0), nearest = vec4(0.0, 0.0, 0.0, 1.0);
    float n = 0.0, off = 1e9;
    for (int k = 0; k < 4; k++) {
      ivec2 q = p + (k == 0 ? ivec2(-1, 0) : k == 1 ? ivec2(1, 0) : k == 2 ? ivec2(0, -1) : ivec2(0, 1));
      if (q.x < 0 || q.y < 0 || q.x >= size.x || q.y >= size.y) continue;
      vec4 v = traced(q);
      float dq = sceneKm(q, rq);
      if (abs(dq - d) < off) { off = abs(dq - d); nearest = v; }
      if (!sameDepth(dq, d)) continue;
      mn = min(mn, v);
      mx = max(mx, v);
      sum += v;
      n += 1.0;
    }
    vec4 avg = n > 0.0 ? sum / n : nearest;
    if (uHistOn < 0.5) { gl_FragColor = avg; return; }
    vec4 pc = d < 1e4 ? uPrevViewProjG * vec4((uCamPos + rd * d) * 1000.0, 1.0) : uPrevViewProj * vec4((uCamPos + rd * 50.0) * 1000.0, 1.0);
    vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
    if (pc.w <= 0.0 || any(lessThan(puv, vec2(0.0))) || any(greaterThan(puv, vec2(1.0)))) { gl_FragColor = avg; return; }
    float seen;
    vec4 hist = historyAt(tHist, tDepPrev, puv, d, seen);
    // (no neighbour that saw the same: it was traced itself last frame, so its history is right)
    gl_FragColor = seen <= 0.0 ? avg : n > 0.0 ? clamp(hist, mn, mx) : hist;
  }
`;

/** The scene's distance (km) along each low-res pixel's ray, as the volume pass computes it:
 *  kept for the next frame, so its history can be dropped where that distance changed. */
export const depthKmFrag = /* glsl */ `
  uniform sampler2D tDepth;
  uniform mat4 uInvProj, uCamWorld;
  uniform vec3 uCamPos;
  uniform float uLogFar;
  varying vec2 vUv;
  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec4 vp = uInvProj * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(mat3(uCamWorld) * normalize(vp.xyz / vp.w));
    float dpt = texture(tDepth, vUv).x;
    float sceneT = 1e4;
    if (dpt < 1.0) {
      if (uLogFar > 0.0) {
        float w = exp2(dpt * uLogFar) - 1.0;
        vec3 vd = normalize(vp.xyz / vp.w);
        sceneT = w / max(-vd.z, 1e-4) / 1000.0;
      } else {
        vec4 sp = uInvProj * vec4(ndc, dpt * 2.0 - 1.0, 1.0);
        sceneT = length(sp.xyz / sp.w) / 1000.0;
      }
    }
    if (dpt >= 1.0 && rd.y < 0.0) sceneT = -uCamPos.y / rd.y;
    gl_FragColor = vec4(min(sceneT, 1e4), 0.0, 0.0, 1.0);
  }
`;

export const groundVert = /* glsl */ `
  varying vec3 vWorld;
  void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
`;

export const groundFrag = /* glsl */ `
  ${COMMON}
  uniform sampler3D tLight, tLightF;
  varying vec3 vWorld;
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec2 en = vec2(vWorld.x, -vWorld.z) / 1000.0;
    float f = h2(floor(en * 1.25));
    vec3 field = mix(vec3(0.16, 0.22, 0.08), vec3(0.30, 0.27, 0.14), f);
    field *= 0.85 + 0.3 * texture(tNoise, vec3(en.x, 0.3, en.y) / 0.4).g;
    vec3 uvw = toUVW(vec3(en.x, 0.05, -en.y));
    vec2 lt = vec2(1.0);
    vec3 fu = toUVWFine(vec3(en.x, 0.04, -en.y));
    if (uUseFine > 0.5 && inFine(fu)) lt = texture(tLightF, fu).rg;
    else if (all(greaterThan(uvw.xy, vec2(0.0))) && all(lessThan(uvw.xy, vec2(1.0)))) lt = texture(tLight, uvw).rg;
    float wet = smoothstep(0.1, 0.6, precipAt(en));
    vec3 col = field * (vec3(1.0, 0.9, 0.78) * 3.2 * max(uSun.y, 0.0) * lt.r + vec3(0.22, 0.26, 0.32) * (0.2 + 0.8 * lt.g));
    col *= 1.0 - 0.3 * wet;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const compositeFrag = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tScene, tDepth, tVol;
  uniform mat4 uInvProj, uCamWorld;
  uniform vec3 uSun;
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec4 vp = uInvProj * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(mat3(uCamWorld) * normalize(vp.xyz / vp.w));
    float d = texture2D(tDepth, vUv).x;
    vec3 bg;
    if (d >= 1.0) {
      float up = max(rd.y, 0.0);
      bg = mix(vec3(0.55, 0.60, 0.66), vec3(0.16, 0.27, 0.48), pow(up, 0.5));
      float sd = max(dot(rd, uSun), 0.0);
      bg += vec3(1.0, 0.85, 0.6) * (pow(sd, 600.0) * 40.0 + pow(sd, 8.0) * 0.5);
      if (rd.y < 0.0) bg = vec3(0.55, 0.60, 0.66);
    } else {
      vec4 sp = uInvProj * vec4(ndc, d * 2.0 - 1.0, 1.0);
      float dist = length(sp.xyz / sp.w) / 1000.0;
      bg = mix(texture2D(tScene, vUv).rgb, vec3(0.55, 0.60, 0.66), 1.0 - exp(-dist / 180.0));
    }
    vec4 vol = texture2D(tVol, vUv);
    vec3 col = bg * vol.a + vol.rgb;
    col = aces(col * 0.75);
    gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
  }
`;
