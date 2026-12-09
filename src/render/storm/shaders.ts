/**
 * POC (Phase 10) shaders.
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
  uniform float uUseFine, uTime, uBaseH, uRainK, uStriation, uTowerScale, uWallGrow, uMesoAng, uFlank;
  uniform float uRainAnvil; // 1: the rain falls out of the anvil overhang through clear air (LP)
  uniform float uMesoV, uTorVm, uTorRk; // mesocyclone wind (m/s), tornado wind (m/s) and core radius (km)
  uniform vec3 uSun;
  // The storm's structure (reference spec "The structure"), storm frame km, from model.ts skeleton()
  uniform vec2 uUp, uTiltV, uShearV; // updraft base centre, its tilt per km of height, shear direction
  uniform vec2 uFF[4];   // forward-flank gust front, from the mesocyclone downshear
  uniform vec2 uRF[5];   // rear-flank gust front, from the mesocyclone S/SW
  uniform vec3 uWallC;   // wall cloud centre and radius
  uniform vec4 uClear;   // clear slot: inner, outer radius; from, to angle (rad, CCW from east)
  uniform vec2 uCoreP;   // forward-flank rain core
  uniform vec2 uIB[5];   // inflow band: far (E) to near (curling N of the updraft)
  uniform vec4 uBands[3];  // inflow bands from the S/SE: inner end x, y, outward bearing (rad), length (km)
  uniform float uOccl;     // occlusion 0..1
  // Whole-storm life cycle (lifecycle.ts): tower top (km), overshoot 0..1, anvil (start, front
  // km along the shear, upshear lip 0..1), rain reached the ground 0..1, inflow cloud 0..1, decay 0..1
  uniform float uTop, uOvershoot, uRainGround, uInflowK, uDecay, uShelf, uTowerFade, uAnvilFade;
  uniform vec3 uAnvil;
  // Parcel mode (simpleClouds.ts): the cloud comes from the storm's parcels, splatted into
  // tParcel (the coarse grid's layout) and tParcelF (the fine grid's); the analytic shapes are off.
  uniform float uParcels;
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
    float rt = max(uTorRk, 0.02);
    float vt = uTorVm * (r < rt ? r / rt : rt / r);
    // only the mesocyclone (3-8 km across) turns; outside ~5 km the air follows the storm's
    // inflow and outflow, not a circle (the flanking line must not orbit the storm)
    return min((vm + vt) / max(rm, 30.0), 0.1) * smoothstep(7.0, 1.5, h) * smoothstep(5.0, 3.0, r);
  }
  // Flow noise: two copies of the coordinates carried round by the flow, each restarted every
  // FLOW_T seconds and crossfaded, so the texture moves with the wind but never winds up.
  const float FLOW_T = 60.0;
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
  float segDist(vec2 p, vec2 a, vec2 b, out float t) {
    vec2 ab = b - a; t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
    return length(p - a - ab * t);
  }
  // Signed distance to the forward-flank gust front (+ = its cool, north side) and the distance
  // along it from the mesocyclone (km).
  float ffgf(vec2 p, out float along) {
    float best = 1e9, sgn = 1.0, acc = 0.0;
    along = 0.0;
    for (int i = 0; i < 3; i++) {
      vec2 a = uFF[i], b = uFF[i + 1];
      float t; float d = segDist(p, a, b, t);
      if (d < best) {
        best = d; along = acc + t * length(b - a);
        vec2 ab = b - a, ap = p - a;
        sgn = ab.x * ap.y - ab.y * ap.x >= 0.0 ? 1.0 : -1.0;
      }
      acc += length(b - a);
    }
    return best * sgn;
  }
  // Distance to the rear-flank gust front and the distance along it (km).
  float rfgf(vec2 p, out float along) {
    float best = 1e9, acc = 0.0;
    along = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 a = uRF[i], b = uRF[i + 1];
      float t; float d = segDist(p, a, b, t);
      if (d < best) { best = d; along = acc + t * length(b - a); }
      acc += length(b - a);
    }
    return best;
  }
  // The point s km along the rear-flank gust front from the mesocyclone.
  vec2 rfgfAt(float s) {
    float acc = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 a = uRF[i], b = uRF[i + 1];
      float L = length(b - a);
      if (s <= acc + L || i == 3) return a + (b - a) * clamp((s - acc) / L, 0.0, 1.5);
      acc += L;
    }
    return uRF[4];
  }
  // Distance to the inflow band's path, and the distance along it from its near (storm) end, km.
  float ibDist(vec2 p, out float fromNear) {
    float best = 1e9, acc = 0.0, at = 0.0, total = 0.0;
    for (int i = 0; i < 4; i++) total += length(uIB[i + 1] - uIB[i]);
    for (int i = 0; i < 4; i++) {
      float t; float d = segDist(p, uIB[i], uIB[i + 1], t);
      if (d < best) { best = d; at = acc + t * length(uIB[i + 1] - uIB[i]); }
      acc += length(uIB[i + 1] - uIB[i]);
    }
    fromNear = total - at;
    return best;
  }
  // Signed distance to the rear-flank gust front (+ = its warm, east side ahead of the outflow).
  float rfgfSigned(vec2 p, out float along) {
    float best = 1e9, sgn = 1.0, acc = 0.0;
    along = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 a = uRF[i], b = uRF[i + 1];
      float t; float d = segDist(p, a, b, t);
      if (d < best) {
        best = d; along = acc + t * length(b - a);
        vec2 ab = b - a, ap = p - a;
        sgn = ab.x * ap.y - ab.y * ap.x >= 0.0 ? 1.0 : -1.0;
      }
      acc += length(b - a);
    }
    return best * sgn;
  }
  // Striations: smooth bands curving round the mesocyclone, turning with it (the rotating
  // updraft base's laminar look). Noise stretched along the circulation, fine across it.
  float striation(vec2 en, float h) {
    float r = length(en);
    float th = atan(en.y, en.x) - uMesoAng * 0.5 * smoothstep(6.0, 2.0, r);
    vec3 q = vec3(cos(th) * 1.1, r * 3.2 + h * 5.0, sin(th) * 1.1);
    return 0.65 * texture(tNoise, q * 0.25).g + 0.35 * texture(tNoise, q * 0.55 + 7.3).g;
  }
  // Inflow accelerating into the updraft: speed v(s) = a + b / (s + 1) km/s at s km out. Returns
  // the travel time (s) from s to the storm, so a texture sampled at a·(tau(s) + time) streams
  // inward, speeding up and stretching as it is drawn in.
  float inflowTau(float s, float a, float b) { return ((s + 1.0) - (b / a) * log(a * (s + 1.0) + b)) / a; }
  // Tail cloud: a short ragged band from the wall cloud toward the forward-flank rain core.
  vec2 tailDir() { return normalize(uCoreP - uWallC.xy); }
  vec2 tailStart() { return uWallC.xy + tailDir() * uWallC.z * 0.8; }
  // Clear slot: the rear-flank downdraft's dry descending air clears the cloud inside the hook's
  // curl, behind the wall cloud, wrapping with the hook. Its plan shape comes with the rain field
  // (tPrecip.g, model.ts precipFields), so it always lines up with the hook echo on radar. Deepest
  // at the base and fully clear there; it eats up into the cloud above to ~3 km over the base,
  // with ragged edges.
  float clearSlot(vec2 en, float h, float n) {
    vec2 uv = (en - PGRID.xy) / PGRID.zw;
    if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
    float sl = texture(tPrecip, uv).g;
    if (sl <= 0.0) return 0.0;
    // ragged in plan (large and ~0.5 km lumps) and in height: torn, sloping edges, not a cut-out
    float nf = texture(tNoise, vec3(en.x / 0.7, h * 1.2 - uTime * 0.002, en.y / 0.7)).r;
    float plan = smoothstep(0.25, 0.75, sl + (n - 0.5) * 0.55 + (nf - 0.5) * 0.6);
    float top = uBaseH + 0.6 + 2.4 * sl + (nf - 0.5) * 0.8; // cut deepest at the slot's middle
    float depth = 1.0 - smoothstep(top - 0.6, top, h);
    return plan * depth;
  }

  // Low-level features too small for the coarse grid: evaluated per sample, only near the base.
  float lowCloud(vec3 p) {
    if (uParcels > 0.5) return 0.0;
    float h = p.y;
    float hw = uBaseH - 0.5 * uWallGrow;
    if (h < min(hw, uBaseH - 0.5) - 0.35 || h > uBaseH + 1.3) return 0.0; // (the shelf and its scud hang ~0.5 km under the base)
    vec2 en = vec2(p.x, -p.z);
    // cheap bounds first: the wall cloud and its lowered base, and either side of the FFGF
    float sF;
    float dF = ffgf(en, sF);
    bool nearMeso = length(en - uWallC.xy) < uWallC.z * 1.6 + 0.6;
    float tT; float dT = segDist(en, tailStart(), tailStart() + tailDir() * 3.0, tT);
    bool nearTail = dT < 1.2;
    float sR;
    float dR = rfgfSigned(en, sR);
    float shelfK = max(smoothstep(0.05, 0.6, uOccl) * 0.6 * (1.0 - smoothstep(0.0, 0.3, uDecay)), uShelf); // modest late in maturity, strongest mid-decay, gone as the storm dies
    float shelfL = 6.0 + 4.0 * uShelf; // km along the gust front
    bool nearShelf = sR < shelfL && dR > -0.6 && dR < 1.6 + 0.6 * uShelf && h < uBaseH + 0.5;
    if (!nearMeso && !nearTail && !nearShelf) return 0.0;
    vec2 e0, e1; float w0;
    flowFrames(en, h, e0, e1, w0);
    float zz = h * 1.5 - uTime * 0.002;
    float n = fblend(texture(tNoise, vec3(e0.x, zz, e0.y) / 1.3).r, texture(tNoise, vec3(e1.x, zz, e1.y) / 1.3).r, w0);
    // ~100 m lumps, carried round by the same flow: the texture that shows the rotation
    float n2 = fblend(texture(tNoise, vec3(e0.x, zz * 2.0, e0.y) / 0.45).r, texture(tNoise, vec3(e1.x, zz * 2.0, e1.y) / 0.45).r, w0);
    float c = 0.0;
    float rm = length(en - uWallC.xy); // the wall cloud hangs on the updraft's rear flank, not centred on the meso
    // Wall cloud: an abrupt, block-like lowering under the rain-free base (1-4 km across, a few
    // hundred metres down), steep-sided, its sides banded by the rotation, its bottom lumpy.
    float grow = smoothstep(0.05, 0.3, uWallGrow);
    {
      float ang = atan(e0.y, e0.x);
      float bands = 0.04 * sin(h * 60.0 + ang * 2.0);
      float taper = mix(0.88, 1.0, smoothstep(hw, hw + 0.15, h)); // near-vertical sides
      float f = 1.0 - rm / (uWallC.z * taper * (1.0 + bands)) + (n - 0.5) * 0.22 + (n2 - 0.5) * 0.2;
      float bottom = hw + (n2 - 0.5) * 0.1 - (n - 0.5) * 0.05;
      c = max(c, smoothstep(0.0, 0.08, f) * smoothstep(bottom, bottom + 0.03, h) * grow * step(h, uBaseH + 0.05));
      // Scud: ragged fragments condensing in the moist inflow round and under the wall's edge,
      // mostly on its inflow (east and south) side, rising fast (~8 m/s) into it as they turn.
      vec2 rel = en - uWallC.xy;
      float inflowSide = smoothstep(-0.3, 0.6, dot(rel / max(rm, 1e-3), normalize(vec2(1.0, -0.6))));
      float zs = (h - uTime * 0.008) / 0.18;
      float ns = fblend(texture(tNoise, vec3(e0.x / 0.35, zs, e0.y / 0.35)).r, texture(tNoise, vec3(e1.x / 0.35, zs, e1.y / 0.35)).r, w0);
      float ring = 1.0 - abs(rm - uWallC.z * 1.05) / (uWallC.z * 0.4);
      float band = smoothstep(hw - 0.35, hw - 0.15, h) * (1.0 - smoothstep(hw - 0.02, hw + 0.06, h));
      float fs = ring + (ns - 0.6) * 2.2 + (n - 0.5) * 0.6;
      c = max(c, 0.55 * smoothstep(0.0, 0.4, fs) * band * mix(0.3, 1.0, inflowSide) * grow);
    }
    // Tail cloud: short (~3 km), lowered and ragged, from the wall cloud toward the forward-flank
    // rain core (Moller et al. 1994). Its cloud is drawn into the wall cloud, accelerating from
    // ~15 m/s to ~30 m/s as it arrives.
    if (uWallGrow > 0.05 && nearTail) {
      float t = tT;
      float d = dT;
      float width = mix(0.6, 0.3, t) * (1.0 - smoothstep(0.85, 1.0, t));
      float along = 0.015 * (inflowTau(t * 3.0, 0.015, 0.015) + uTime);
      float nt = texture(tNoise, vec3(along * 1.2, h * 3.0, d * 2.5)).r;
      float f = 1.0 - d / width + (nt - 0.5) * 1.1 + (n2 - 0.5) * 0.5;
      // ragged bottom with hanging lumps; the top merges into the base above
      float bot = mix(hw + 0.02, hw + 0.25 * (uBaseH - hw), smoothstep(0.3, 1.0, t)) + (nt - 0.5) * 0.1 - max(n2 - 0.6, 0.0) * 0.25;
      float topT = uBaseH + 0.05;
      c = max(c, smoothstep(0.0, 0.3, f) * smoothstep(bot, bot + 0.04, h) * (1.0 - smoothstep(topT - 0.05, topT, h)) * grow);
    }
    // Shelf cloud on the rear-flank gust front's leading (warm, east) side: not a defining
    // feature of a classic supercell, so modest, and only late as the outflow surges (occlusion).
    if (nearShelf && shelfK > 0.03) {
      // A wedge, not a slab: lowest at the back over the deepest outflow, rising to a thin
      // leading edge facing the inflow, tiered and banded along the gust front, with a lumpy
      // underside and scud; its top merges into the base above (it hangs from the storm).
      float t = clamp(sR / shelfL, 0.0, 1.0);
      float wdt = 1.4 + 0.6 * uShelf;
      float lead = clamp(dR / wdt, 0.0, 1.0); // 0 at the gust front, 1 at the shelf's leading edge
      float st = striation(en, h);
      float drop = mix(0.45, 0.15, t) * (0.35 + 0.65 * shelfK);
      float bot = uBaseH - drop * (1.0 - lead) - 0.05 * lead + (n2 - 0.5) * 0.12 + 0.04 * sin((sR + dR) * 6.0 + (n - 0.5) * 3.0);
      float topS = uBaseH + 0.25 * (1.0 - lead) + (n - 0.5) * 0.15;
      float f = 1.0 - abs(dR - 0.5 * wdt) / (0.65 * wdt) + (st - 0.5) * 0.6 + (n - 0.5) * 0.4;
      float shelf = 0.8 * smoothstep(0.0, 0.3, f) * smoothstep(bot, bot + 0.05, h) * (1.0 - smoothstep(topS - 0.1, topS, h)) * smoothstep(0.2, 0.8, sR) * (1.0 - smoothstep(0.75, 1.0, t)) * shelfK;
      // scud ragged under its leading half
      float scud = smoothstep(0.62, 0.8, n2) * smoothstep(0.2, 0.6, lead) * smoothstep(bot - 0.3, bot - 0.12, h) * (1.0 - smoothstep(bot - 0.03, bot + 0.03, h));
      c = max(c, max(shelf, 0.5 * scud * shelfK * smoothstep(0.0, 0.3, f)));
    }
    return c * (1.0 - clearSlot(en, h, n));
  }

  // Inflow-side cloud at the base, larger than the near features: baked into the grids (coarse
  // and fine), so it is lit by the baked light and costs nothing per pixel.
  float inflowCloud(vec2 en, float h) {
    if (h < uBaseH - 0.15 || h > uBaseH + 0.7) return 0.0;
    float c = 0.0;
    float sIB;
    float dIB = ibDist(en, sIB);
    bool nearBand = dIB < 2.0 && h > uBaseH - 0.05;
    // Beaver tail: a broad, smooth, flat band at the base along the rain area's south edge,
    // parallel to the inflow, laminar, its texture carried in toward the updraft (~20 -> 40 m/s).
    if (nearBand) {
      float t = clamp(sIB / 18.0, 0.0, 1.0); // 0 at the storm, 1 far out
      float hc = uBaseH + mix(0.12, 0.0, t);
      float thick = mix(0.25, 0.2, t);
      float sAdv = 0.02 * (inflowTau(sIB, 0.02, 0.02) + uTime);
      float nb = texture(tNoise, vec3(sAdv * 0.5, h * 2.0, dIB * 0.8)).r;
      float nb2 = texture(tNoise, vec3(sAdv * 1.6, h * 4.0, dIB * 2.0)).g;
      float lam = 0.85 + 0.15 * sin(sAdv * 3.2 + dIB * 6.0 + (h - hc) * 30.0);
      float f = 1.0 - dIB / mix(1.5, 0.9, t) + (nb - 0.5) * 0.35;
      float v = 1.0 - abs(h - hc) / thick + (nb - 0.5) * 0.25;
      float join = smoothstep(0.3, 1.2, sIB); // merges into the base rather than ending
      c = max(c, 0.7 * mix(0.7, 1.0, smoothstep(0.3, 0.6, nb2)) * lam * join * smoothstep(0.0, 0.35, f) * smoothstep(0.0, 0.3, v) * (1.0 - smoothstep(0.75, 1.0, t)));
    }
    // Inflow bands: lines of cumulus 10-30 km long spiralling in cyclonically toward the updraft
    // from the S and SE (model.ts bandPoint). Uneven: the width wanders, the line breaks into
    // gaps, and the puffs vary in size; all of it is carried in with the flow (~15 -> 25 m/s).
    vec2 relU = en - uUp;
    float rU = length(relU), phiU = atan(relU.y, relU.x);
    if (h < uBaseH + 0.7) {
      for (int i = 0; i < 3; i++) {
        vec4 B = uBands[i]; // outer bearing, length, strength, half-width
        float s = rU - ${BAND_R0.toFixed(1)};
        if (s < -0.5 || s > B.y + 0.5) continue;
        float u = clamp((B.y - s) / B.y, 0.0, 1.0);
        float dphi = mod(phiU - (B.x + ${BAND_CURL.toFixed(3)} * u * u) + 3.14159265, 6.2831853) - 3.14159265;
        float w = rU * dphi;
        float fi = float(i);
        float sAdv = 0.015 * (inflowTau(s, 0.015, 0.01) + uTime);
        float wid = B.w * (0.5 + 1.0 * texture(tNoise, vec3(sAdv * 0.09 + fi * 0.37, 0.41, 0.23 + fi * 0.3)).g);
        if (abs(w) > wid * 1.8 + 0.4) continue;
        float nb = texture(tNoise, vec3(sAdv * 0.8 + fi * 3.1, h * 2.0, w * 0.8)).r;
        float nb2 = texture(tNoise, vec3(sAdv * 1.6, h * 3.0, w * 1.6 + fi * 1.7)).g;
        float big = texture(tNoise, vec3(sAdv * 0.25 + fi * 0.71, 0.13, 0.57 + fi * 0.2)).r; // puff size along the line
        float gap = smoothstep(0.32, 0.5, texture(tNoise, vec3(sAdv * 0.14 + fi * 0.53, 0.77, 0.31)).g + 0.3 * (B.z - 0.6));
        float elem = smoothstep(mix(0.5, 0.36, big), mix(0.66, 0.56, big), 0.65 * nb + 0.35 * nb2);
        float bot = uBaseH - 0.05 + 0.03 * (nb2 - 0.5);
        float top = bot + (0.12 + 0.45 * big * B.z) * (0.4 + 0.6 * elem * nb) + 0.06;
        float f = 1.0 - abs(w) / wid + (nb - 0.5) * 0.7;
        float ends = smoothstep(-0.3, 1.0, s) * (1.0 - smoothstep(B.y * 0.5, B.y, s));
        c = max(c, mix(0.55, 0.85, B.z) * elem * gap * ends * smoothstep(0.0, 0.3, f) * smoothstep(bot, bot + 0.03, h) * (1.0 - smoothstep(top - 0.06, top, h)));
      }
      // scattered cumulus fragments in the inflow sector (S to ESE of the updraft), thickening
      // toward the storm: what the bands condense out of
      float sector = smoothstep(-2.1, -1.8, phiU) * (1.0 - smoothstep(-0.5, -0.2, phiU)) * smoothstep(5.0, 7.0, rU) * (1.0 - smoothstep(18.0, 26.0, rU));
      if (sector > 0.0) {
        float fa = 0.012 * uTime;
        float nf = texture(tNoise, vec3(en.x * 0.45 - fa * 0.6, h * 2.5, en.y * 0.45 + fa)).r;
        float nf2 = texture(tNoise, vec3(en.x * 1.1, h * 4.0, en.y * 1.1)).g;
        float fr = smoothstep(0.7, 0.8, 0.7 * nf + 0.3 * nf2 + 0.06 * smoothstep(20.0, 7.0, rU));
        float bot = uBaseH - 0.03, top = bot + 0.1 + 0.2 * nf2;
        c = max(c, 0.55 * fr * sector * smoothstep(bot, bot + 0.03, h) * (1.0 - smoothstep(top - 0.05, top, h)));
      }
    }
    return c * uInflowK;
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
    float bil = fblend(texture(tNoise, q0 / 5.5).r, texture(tNoise, q1 / 5.5).r, w0);
    // the fine grid can hold smaller billows
    if (fine && uParcels < 0.5) bil = mix(bil, fblend(texture(tNoise, q0 / 2.0).r, texture(tNoise, q1 / 2.0).r, w0), 0.4);
    float cloud = 0.0;

    float Pq = precipAt(en - uTiltV * max(h - uBaseH, 0.0) * 0.5); // shafts lean with the updraft's tilt
    float lam = 0.0;
    if (uParcels > 0.5) {
      // The parcels' summed cover (each a smooth ellipsoid), roughened at its edges by the same
      // flow-carried billows as the analytic clouds, so the edges are cloud, not spheres.
      vec2 cg = fine ? texture(tParcelF, vec3(vUv, uLayerV)).rg : texture(tParcel, vec3(vUv, uLayerV)).rg;
      float c = cg.r;
      lam = clamp(cg.g / max(c, 1e-3), 0.0, 1.0);
      float edge = smoothstep(0.0, 0.5, c) * (1.0 - smoothstep(0.8, 1.6, c));
      // convective cloud: rounded lobes ~1-2 km across (the grid resolves them, so the baked light
      // shades their creases), on top of the larger billows; laminar cloud keeps a smooth outline
      float ls2 = 2.4 * clamp(uTowerScale, 0.45, 1.0); // lobes sized to the cloud (a young cumulus is small)
      float lob = fblend(texture(tNoise, q0 / ls2).r, texture(tNoise, q1 / ls2).r, w0);
      float f = c + ((bil - 0.5) * 0.55 + (big - 0.5) * 0.3 + (lob - 0.5) * 0.6 * (1.0 - lam)) * edge * (1.0 - 0.75 * lam);
      // the fine grid resolves 100-300 m detail: put it in the density itself (lit by the bake), so
      // close views have crisp lumps instead of soft balloons
      if (fine) f += (fblend(texture(tNoise, q0 / 0.35).r, texture(tNoise, q1 / 0.35).r, w0) - 0.5) * 0.4 * edge * (1.0 - lam);
      // (the coarse grid's 500 m voxels: a gentler ramp, so the cloud fades in over a voxel or two.
      // The steep one made each voxel nearly all or nothing, and from afar the towers showed the
      // voxels as blocks, the ray steps aliasing on their hard faces as diagonal hatching)
      cloud = fine ? smoothstep(0.22, 0.7, f) : smoothstep(0.12, 0.85, f);
      // the anvil's top is flat at the tropopause: the cloud ends there sharply (splatted ellipsoids
      // poked their rounded caps above it), except the overshooting top over the updraft
      float ot = 1.0 - smoothstep(2.5, 4.0, length(en - towerAxis(h)));
      cloud *= mix(1.0 - smoothstep(uTop - 0.05, uTop + 0.15, h), 1.0, ot);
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
          float th = atan(dA.y, dA.x) - uMesoAng * 0.3;
          float band = 0.5 + 0.5 * sin(6.2832 * (h - uBaseH) / 0.7 + th * 0.15);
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
    } else {
    // Updraft tower: tilted downshear, crisp cauliflower on the upshear side,
    // banded ("mothership" striations) in its rotating lower half.
    if (h > uBaseH - 0.06 && h < uTop + 0.5) {
      vec2 d2 = en - towerAxis(h);
      // a soft, slightly ragged base (a hard cut drew differently in the fine and coarse grids)
      float baseT = smoothstep(uBaseH - 0.04, uBaseH + 0.1, h + (bil - 0.5) * 0.1);
      float ang = atan(d2.y, d2.x);
      // a bell: broad at the base (~11 km, the rotating updraft base), narrowing to ~6.5 km by
      // 3 km above it, widening a little again aloft
      // (the broad rotating base comes with the mesocyclone: a young tower has none)
      float mesoK = clamp(uMesoV / 18.0, 0.0, 1.0); // ~1 once the mesocyclone has formed
      float R = uTowerScale * (3.2 + 2.3 * mesoK * (1.0 - smoothstep(uBaseH, uBaseH + 3.0, h)) + 1.1 * smoothstep(uBaseH + 2.0, 10.0, h)); // widening with height
      float band = smoothstep(uBaseH, uBaseH + 0.6, h) * (1.0 - smoothstep(4.0, 7.0, h));
      R *= 1.0 - 0.2 * uStriation * band * (0.5 + 0.5 * sin(h * 9.0 + ang - uMesoAng * 0.3));
      float f = 1.0 - length(d2) / R + (bil - 0.5) * 0.55 + (big - 0.5) * 0.35;
      // decay: the base erodes into ragged pieces as the updraft is undercut
      f += uDecay * ((bil - 0.5) * 0.9 - 0.25) * (1.0 - smoothstep(uBaseH + 0.5, uBaseH + 2.5, h));
      // the top: at the tropopause it spreads into the anvil
      float top = 1.0 - smoothstep(uTop - 1.2, uTop - 0.4, h + (bil - 0.5) * 0.8);
      // decay: the glaciating tower thins as a whole (uTowerFade) and its lower part, undercut by
      // the outflow, goes a little first, so its edges fray into the fibrous texture
      float dis = 1.0 - 0.4 * uDecay * (1.0 - smoothstep(uBaseH, uBaseH + 4.0, h));
      cloud = max(cloud, clamp(f * 2.5, 0.0, 1.0) * top * baseT * dis * uTowerFade);
    }
    // Flanking line: towers along the rear-flank gust front, stepping up toward the updraft, on a
    // low band of cloud along the gust front. In the storm's frame the towers drift in along the
    // line toward the updraft (~7 m/s), billowing up as they go, growing taller and wider; each
    // forms at the outer end and merges into the updraft at the inner end, so the staircase
    // renews rather than sliding or orbiting.
    if (uFlank > 0.0 && h > uBaseH - 0.5 && h < 10.0) {
      const float FL_V = 0.007; // km/s along the line, toward the updraft
      // The gust front's own cloud: not a smooth wedge but broken, lumpy cloud along the outflow
      // boundary: its width wanders and it breaks into gaps, small cumulus bubble up on it, and
      // under its lowered, ragged base hang scud fragments. All of it drifts in along the line.
      {
        float along; float d = rfgf(en, along);
        float t = clamp(along / 12.0, 0.0, 1.0);
        float r0 = mix(1.3, 0.5, t) * mix(0.3, 1.0, uFlank);
        float top0 = uBaseH + mix(1.8, 0.7, t) * uFlank;
        if (d < r0 * 2.1 && h < top0 + 1.6) { // noise only where the band can be
          float a = along + FL_V * uTime;
          float nl = texture(tNoise, vec3(a / 5.5, (h - uTime * 0.004) / 5.5, d / 5.5)).r;
          float nw = texture(tNoise, vec3(a / 9.0, 0.37, 0.61)).g; // width, ~3-4 km scale
          float r = r0 * (0.55 + 0.9 * nw);
          float gap = smoothstep(0.28, 0.48, texture(tNoise, vec3(a / 7.0 + 0.5, 0.71, 0.13)).g);
          float nb = texture(tNoise, vec3(a, h - uTime * 0.006, d) / 1.1).r; // ~1 km lumps, rising
          float bub = smoothstep(0.5, 0.8, texture(tNoise, vec3(a / 2.2, 0.29, d / 2.2 + 0.4)).r);
          float top = top0 + 1.0 * bub;
          float bot = uBaseH - 0.12 - 0.15 * nb;
          float f = 1.0 - d / r - max(h - top, 0.0) / 0.8 + (nl - 0.5) * 0.7 + (nb - 0.5) * 0.6;
          float c = clamp(f * 2.5, 0.0, 1.0) * gap * smoothstep(bot, bot + 0.08, h);
          float scud = smoothstep(0.62, 0.8, nb) * (1.0 - smoothstep(0.6, 1.1, d / r))
                     * smoothstep(bot - 0.35, bot - 0.15, h) * (1.0 - smoothstep(bot - 0.02, bot + 0.05, h));
          c = max(c, 0.6 * scud * gap);
          cloud = max(cloud, c * (1.0 - smoothstep(11.0, 13.0, along)));
        }
      }
      float fs = uFlank; // the towers grow in (and die away) with the flanking line
      const float SLOT = 3.0; // km between towers
      float ph = fract(uTime * FL_V / SLOT), cyc = floor(uTime * FL_V / SLOT);
      for (int k = 0; k < 5; k++) {
        float u = float(k) + 1.0 - ph; // slot coordinate, 0..5, decreasing with time
        float life = smoothstep(0.4, 1.0, u) * (1.0 - smoothstep(4.0, 4.9, u)); // forms out there, merges in here
        if (life <= 0.0) continue;
        vec2 c = rfgfAt(SLOT * u);
        float r = (1.5 - 0.2 * u) * mix(0.35, 1.0, fs) * mix(0.6, 1.0, life);
        float top = uBaseH + ((8.5 - 1.5 * u) - uBaseH) * pow(fs, 0.8) * mix(0.2, 1.0, life);
        float dh = max(h - (top - r * 1.3), 0.0) / (r * 1.3);
        vec2 rel = en - c;
        // noise only within reach of this tower (noise and lean add at most 0.8 to 1 - d)
        if (length(rel) > r * 1.85 || dh > 1.85) continue;
        float d = length(vec2(length(rel) / r, dh));
        float lean = dot(rel, normalize(uUp - c)) / r; // fuller toward the main updraft
        // texture in the tower's own frame, so it travels with the tower, rising as it grows
        float id = mod(float(k) + cyc, 64.0); // the tower's identity, kept as it moves from slot to slot
        vec3 tq = vec3(rel.x + id * 7.3, h - uTime * 0.004, rel.y);
        float tb = texture(tNoise, tq / 5.5).r, tB = texture(tNoise, tq / 16.0).g;
        float f = 1.0 - d + (tb - 0.5) * 0.9 + (tB - 0.5) * 0.4 + 0.15 * lean;
        cloud = max(cloud, clamp(f * 2.5, 0.0, 1.0) * smoothstep(uBaseH + 0.1, uBaseH + 0.3, h));
      }
    }
    // Precipitation region: under the anvil downshear the storm is rain, not cumuliform cloud.
    // Here only the lowered, ragged scud base under the heaviest rain is cloud; the rain shafts
    // themselves (below) rise through the air toward the anvil base.
    if (h > uBaseH - 0.4 && h < uBaseH + 0.5) {
      float f = smoothstep(0.45, 0.9, Pq + (bil - 0.5) * 0.4 + (big - 0.5) * 0.2);
      float lowerB = 0.3 * smoothstep(0.5, 1.0, Pq);
      float band = smoothstep(uBaseH - lowerB - 0.05, uBaseH - lowerB + 0.1, h + (bil - 0.5) * 0.15) * (1.0 - smoothstep(uBaseH + 0.15, uBaseH + 0.45, h));
      // only under real heavy rain (noise let it appear under light rain), and gone with the storm
      cloud = max(cloud, 0.6 * f * band * smoothstep(0.2, 0.45, Pq) * uTowerFade);
    }
    // Precipitation cloud: the storm's body over the rain core, between the base and the anvil.
    // The rain forms here: lifted in the updraft, carried downshear and falling out under the
    // anvil. Its footprint is the radar echo (same lean as the rain shafts), so it is widest and
    // densest over the core and thins downstream with the rain; dense low down where the rain is
    // heavy, wispier up toward the anvil it joins; none over the rear flank.
    if (h > uBaseH + 0.1 && h < 9.7) {
      float rearP = smoothstep(3.8, 2.2, length(en)) * smoothstep(1.2, -0.5, en.y - 0.3 * en.x);
      // Aloft the body is continuous from the updraft tower out over the core: the rain is carried
      // downshear out of the updraft before it falls (no sky between tower and core). Low down the
      // rain-free base under the updraft stays clear of it.
      float dh = max(h - uBaseH, 0.0);
      float tb; float db = segDist(en, towerAxis(h), uCoreP + uTiltV * dh * 0.5, tb);
      float bridge = (1.0 - db / 2.8) * smoothstep(uBaseH + 0.8, uBaseH + 2.5, h);
      float fp = max(Pq, 0.5 * bridge) + (big - 0.5) * 0.25 + (bil - 0.5) * 0.12;
      float foot = smoothstep(0.18, 0.5, fp) * (1.0 - rearP) * notRear(en);
      // a gentle start above the base (a sharp ramp showed the grid's layers as ripples)
      float vert = smoothstep(uBaseH + 0.1, uBaseH + 1.2, h) * (1.0 - smoothstep(9.2, 9.7, h));
      float amp = mix(0.85, 0.45, smoothstep(uBaseH + 1.0, 9.0, h));
      cloud = max(cloud, foot * vert * amp * uTowerFade); // fades with the tower (it outlived it as a floating puff)
    }
    // the RFD's clear slot carves the low and mid-level cloud on the rear flank
    cloud *= 1.0 - clearSlot(en, h, bil);
    // Anvil: flat crisp top at the tropopause, spreading downshear (ENE), short upshear lip.
    if (h > 7.8 && h < 12.6) {
      vec2 dir = uShearV;
      vec2 rel = en - towerAxis(11.0);
      float s = dot(rel, dir), w = dot(rel, vec2(-dir.y, dir.x));
      float hw = s > 0.0 ? 6.0 + 0.32 * s : sqrt(max(36.0 - s * s * 1.8, 0.0)) * uAnvil.z;
      float topH = 12.1 - 0.012 * max(s, 0.0) + 0.5 * exp(-s * s / 30.0) + (big - 0.5) * 0.3;
      float mam = pow(texture(tNoise, vec3(en.x, 9.0, en.y) / 1.4).r, 3.0) * smoothstep(0.0, 8.0, s) * (1.0 - smoothstep(25.0, 45.0, s));
      float botH = mix(min(11.4, uTop - 1.0), 9.0, smoothstep(0.0, 25.0, uAnvil.y)) + 0.05 * max(s, 0.0) - 0.9 * mam + 0.6 * smoothstep(-6.0, 0.0, -abs(s)) + 1.2 * pow(abs(w) / hw, 3.0);
      float f = (1.0 - abs(w) / hw) + (big - 0.5) * 0.4;
      float vert = smoothstep(botH, botH + 0.4, h) * (1.0 - smoothstep(topH - 0.15, topH, h));
      // it reaches as far downstream as it has spread (fading over its last ~40 %), and once the
      // updraft has collapsed its upstream end lets go and drifts off
      float len = max(uAnvil.y - max(uAnvil.x, 0.0), 1e-3);
      float along = smoothstep(uAnvil.x, uAnvil.x + 4.0, s) * (1.0 - smoothstep(uAnvil.y - 0.45 * len, uAnvil.y, s));
      cloud = max(cloud, clamp(f * 3.0, 0.0, 1.0) * vert * along * uAnvilFade);
    }

    } // analytic shapes

    // Rain: curtains below the base slanting with the low-level shear, and rain shafts above the
    // base rising toward the anvil base, thinning with height (not over the rear flank, where the
    // RFD's descending air is drying).
    float rain = 0.0;
    if (h < uBaseH + 1.0) {
      // curtains slant with the low-level wind: in parcel mode ~0.7 km over the fall
      vec2 q2 = en - (uParcels > 0.5 ? vec2(0.5, 0.25) : vec2(0.18, 0.08)) * h;
      // (parcel mode) the curtains' sides are ragged: the echo looked up through a ~1 km warp, so
      // the rain doesn't end in a straight vertical wall
      if (uParcels > 0.5) {
        // (varying with height too: a warp the same at every height left a ruler-straight vertical edge)
        q2 += (vec2(texture(tNoise, vec3(en.x / 3.0, 0.21 + h / 2.5, en.y / 3.0)).g, texture(tNoise, vec3(en.x / 3.0, 0.67 + h / 2.5, en.y / 3.0)).g) - 0.5) * 3.0;
        q2 += (vec2(texture(tNoise, vec3(en.x / 1.1, 0.43 + h / 0.9, en.y / 1.1)).r, texture(tNoise, vec3(en.x / 1.1, 0.89 + h / 0.9, en.y / 1.1)).r) - 0.5) * 1.2;
      }
      float P = precipAt(q2);
      float fadeTop = 1.0 - smoothstep(uBaseH - 0.1, uBaseH + 0.4, h);
      if (uParcels > 0.5) {
        // the rain reaches up into the cloud it falls from (wherever there is cloud just above), so
        // no sliver of clear air shows between the cloud's softened underside and the rain's top;
        // in clear air it still stops at the base
        float cAb = texture(tParcel, toUVW(vec3(en.x, h + 0.4, -en.y))).r;
        fadeTop = max(1.0 - smoothstep(uBaseH + 0.05, uBaseH + 0.3, h), smoothstep(0.1, 0.4, cAb) * (1.0 - smoothstep(uBaseH + 0.5, uBaseH + 1.0, h)));
        fadeTop = max(fadeTop, uRainAnvil);
      }
      rain = rainSigma(P) * uRainGround * fadeTop;
      // under the clear slot the RFD's descending air carries only a light curtain
      if (uParcels > 0.5) { vec2 su = (q2 - PGRID.xy) / PGRID.zw; if (all(greaterThan(su, vec2(0.0))) && all(lessThan(su, vec2(1.0)))) rain *= 1.0 - 0.8 * smoothstep(0.1, 0.5, texture(tPrecip, su).g); }
    }
    if (h > uBaseH - 0.1 && h < 8.0 + 3.0 * uRainAnvil) {
      float rear = smoothstep(3.8, 2.2, length(en)) * smoothstep(1.2, -0.5, en.y - 0.3 * en.x);
      // (an LP's shafts reach up to the anvil they fall from, ~8-10 km)
      float aloft = 0.7 * rainSigma(Pq) * smoothstep(uBaseH - 0.1, uBaseH + 0.3, h) * (1.0 - mix(smoothstep(4.0, 9.2, h), smoothstep(7.5, 10.5, h), uRainAnvil)) * (1.0 - rear) * notRear(en);
      // (parcel mode) above the base, rain is only where there is cloud for it to fall from: in
      // clear air it drew a grey column from the ground up past the base, hiding the base's edge
      // (an LP's rain falls from the anvil through clear air: no cloud of its own under it; its
      // shafts reach up toward the anvil base, thinning with height)
      if (uParcels > 0.5) aloft *= mix(smoothstep(0.05, 0.4, cloud), 1.0, uRainAnvil);
      rain = max(rain, aloft * (0.6 + 0.8 * big));
    }
    if (uParcels < 0.5) cloud = max(cloud, inflowCloud(en, h));
    if (fine) cloud = max(cloud, lowCloud(vec3(en.x, h, -en.y)));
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
    float SIG_C = uParcels > 0.5 ? 20.0 : (fine ? 14.0 : 9.0);
    vec3 p = vec3(en.x, h, -en.y);
    // Each voxel starts its marches at its own fraction of a step (a fixed per-voxel hash, so it
    // doesn't flicker): marches that all started on the voxel stepped through the cloud in lockstep
    // layer by layer, and their error showed as horizontal bands on the shaded sides.
    float jit = fract(sin(dot(vec3(vUv * 512.0, uLayerV * 97.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    // (parcel mode: a 60 m first step in the coarse grid too. With 200 m, 4 optical depths of
    // cloud, each voxel's random start fraction decided most of its shadow, so neighbouring voxels
    // differed wildly: 500 m blocks and vertical streaks over the sunlit tower from afar)
    bool shortStart = fine || uParcels > 0.5;
    float tau = 0.0, ls = shortStart ? 0.06 : 0.2;
    vec3 lp = p - uSun * ls * (1.0 - jit);
    for (int i = 0; i < 30; i++) {
      if (i >= (shortStart ? 30 : 22)) break;
      lp += uSun * ls;
      if (lp.y > HTOP) break;
      vec2 d = sampleDens(lp);
      tau += (d.r * SIG_C + d.g) * ls;
      ls *= fine ? 1.2 : (shortStart ? 1.16 : 1.13); // the fine march must reach as far as the coarse one (~16+ km): a short
      // march left cells near the fine box's top 'sunlit' under the tower and drew a bright window
    }
    // Skylight comes from the whole sky, not straight up: averaged over four directions tilted 40
    // degrees. Marched straight up, every cloud overhead cast a shadow column with ruler-straight
    // vertical edges (and a gap overhead a bright column) down the storm's side.
    const vec3 SKY_DIRS[4] = vec3[4](vec3(0.64, 0.77, 0.0), vec3(-0.64, 0.77, 0.0), vec3(0.0, 0.77, 0.64), vec3(0.0, 0.77, -0.64));
    // Even steps, each voxel starting at its own random fraction of a step and with the four
    // directions turned by its own random angle. Steps that grew geometrically from a fixed start
    // reached a flat overhead deck (the anvil's underside) at the same step in every voxel of a
    // layer, so the skylight changed layer by layer: horizontal stripes along the forward flank.
    float jit2 = fract(jit * 7.31 + 0.37);
    float rotA = jit2 * 6.2832, cr = cos(rotA), sr = sin(rotA);
    float amb = uParcels > 0.5 ? 1.0 : 0.0; // parcel mode: skylight has its own grid (bakeSkyFrag)
    float sls = 1.6; // km per step: ~9.6 km reach, the same in both grids (no seam where they meet)
    for (int k = 0; k < 4; k++) {
      if (uParcels > 0.5) break;
      vec3 d0 = SKY_DIRS[k];
      vec3 dir = vec3(d0.x * cr - d0.z * sr, d0.y, d0.x * sr + d0.z * cr);
      float tauUp = 0.0;
      lp = p + dir * sls * (fract(jit + 0.25 * float(k)) - 1.0);
      for (int i = 0; i < 6; i++) {
        lp += dir * sls;
        if (lp.y > HTOP) break;
        vec2 d = sampleDens(lp);
        tauUp += (d.r * SIG_C + d.g) * sls;
      }
      amb += 0.25 * exp(-tauUp * 0.18);
    }
    gl_FragColor = vec4(exp(-tau), amb, 0.0, 1.0);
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
    gl_FragColor = vec4(mix(prev, amb, uSkyBlend), 0.0, 0.0, 1.0);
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
  uniform vec4 uTorC; // debris-cloud radius scale R (km), debris column top (km), dust strength, multi-vortex 0..1
  uniform float uSpin;  // rad per storm second
  uniform float uFunMode; // 1: radius profile from the sim's condensation physics (uFunR)
  uniform float uFunR[24]; // km, at heights (i / 23) · top

  vec2 torAxis(float y) { // y = h / top, returns (e, n) km
    vec2 a = mix(uTorA.xy, vec2(0.0), y);
    a += uTorA.w * vec2(0.7 * sin(y * 3.14159), -0.22 * sin(y * 6.283 + uTime * 0.05));
    float r = uTorB.x;
    a += vec2(sin(y * 9.0 + uTime * 0.3), -cos(y * 7.0 + uTime * 0.25)) * r * 0.12;
    return a;
  }
  float torRadius(float y) {
    if (uFunMode > 0.5) {
      float fy = clamp(y, 0.0, 1.0) * 23.0;
      int i = int(min(floor(fy), 22.0));
      return mix(uFunR[i], uFunR[i + 1], fy - float(i));
    }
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
    float spin = uTime * uSpin;
    float cs = cos(spin), sn = sin(spin);
    vec2 relr = mat2(cs, -sn, sn, cs) * rel; // sample backwards: the texture turns counter-clockwise
    // Cloud-like texture, the same recipe as the storm's clouds: a soft coverage field eroded by
    // billows (~80 m) and wisps (~25 m), turning with the vortex and rising with its updraft.
    vec3 qc = vec3(relr.x, h - uTime * 0.02, relr.y);
    float bil = texture(tNoise, qc * 1.8).r;   // ~140 m billows
    float nd = texture(tNoise, qc * 6.0).b;    // ~40 m wisps
    float ang = atan(relr.y, relr.x) + y * 4.0;
    float n = texture(tNoise, vec3(cos(ang) * 0.3, h * 2.0 - uTime * 0.01, sin(ang) * 0.3)).g; // faint helical banding
    float r = max(torRadius(y), 1e-4);
    // A condensation funnel is a smooth, fairly sharp-edged surface (the pressure isosurface),
    // marked by spiral bands winding up it, not a cumulus: the clouds' billow erosion made it a
    // lumpy cauliflower column. Billows only roughen its outline a little.
    float ero = (1.0 - bil) * 0.22 + (1.0 - nd) * 0.1 + (n - 0.5) * 0.3;
    float shape2 = clamp((1.0 - d / r) * 2.5, 0.0, 1.0);
    float cond = smoothstep(0.05, 0.45, shape2 + 0.12 - ero * 0.6);
    // only at the funnel itself (its outline roughened by ~10 %): unmasked, the offset left faint
    // condensate wherever the noise allowed it, wisps all round the tornado turning with it
    cond *= 1.0 - smoothstep(0.98, 1.1, d / r + (nd - 0.5) * 0.08);
    // relief: the spiral bands, gently lit and shadowed (lump-by-lump billow relief read as cauliflower)
    vec2 sunR = mat2(cs, -sn, sn, cs) * vec2(uSun.x, -uSun.z);
    float bilS = texture(tNoise, (qc + vec3(sunR.x, uSun.y, sunR.y) * 0.05) * 1.8).r;
    float relief = clamp(0.92 + (n - 0.5) * 0.7 + (bil - bilS) * 0.8, 0.6, 1.2);
    float edge = 1.0 - uTorB.z; // descending tip, ragged
    cond *= smoothstep(edge, edge + 0.04, y + (nd - 0.5) * 0.08);
    float mv = uTorC.w;
    cond *= mix(1.0, 0.3, mv); // multi-vortex: the parent vortex is a thin, broad sheath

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
      float rFun = torRadius(clamp(h / top, 0.0, 1.0));
      // Its top is torn and uneven (puffs thrown up to different heights round the vortex) and it
      // narrows and thins with height: with one top height and straight sides it was a flat drum.
      float big = texture(tNoise, vec3(cos(ang) * 0.35, uTime * 0.01, sin(ang) * 0.35) + vec3(relr.x, 0.0, relr.y) * 1.2).r;
      float topL = topD * (0.45 + 1.0 * big);
      float hl = clamp(h / max(topL, 1e-3), 0.0, 1.5);
      float rc = max((Rd * 0.95 + Rd * 0.6 * exp(-h / (0.08 * Rd + 0.015))) * mix(1.0, 0.7, min(hl, 1.0)), rFun);
      float shapeD = clamp((1.0 - d / rc) * 2.0, 0.0, 1.0);
      // vertical streaks: debris carried up the spiralling flow
      float streak = texture(tNoise, vec3(cos(ang) * 0.5, h * 0.8 - uTime * 0.05, sin(ang) * 0.5)).g;
      float eroD = (1.0 - bilD) * 0.6 + (1.0 - fineN) * 0.25 + (streak - 0.5) * 0.2;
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
    // suction vortices orbiting inside a multi-vortex tornado
    if (mv > 0.0 && h < 0.35) {
      for (int i = 0; i < 5; i++) {
        float fi = float(i);
        float a = uTime * 0.08 + fi * 1.2566;
        vec2 c = uTorA.xy + vec2(cos(a), sin(a)) * 0.55 * uTorB.x;
        float hs = 0.26 + 0.08 * sin(uTime * 0.03 + fi);
        float f = 1.0 - length(en - c) / 0.022 + (nd - 0.5) * 0.5;
        float sv = mv * smoothstep(0.0, 0.4, f) * (1.0 - smoothstep(hs * 0.7, hs, h));
        cond = max(cond, sv * 0.7);
        dust = max(dust, sv * 0.6);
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
  uniform mat4 uPrevViewProj;
  uniform float uHistW, uFrame;
  uniform sampler2D tDepPrev; // last frame's scene distance (km) per low-res pixel (depthKmFrag)
  uniform float uDepPrevOn;
  uniform vec4 uDbgV; // debug: x step scale, y rain scale, z 1 = no erosion
  uniform float uLogFar; // > 0: the scene used a logarithmic depth buffer, log2(far + 1)
  uniform vec3 uFogVol;     // the host scene's fog colour (already scaled by its exposure)
  uniform vec2 uFogVolKm;   // its linear fog near, far (km); far = 0: no host fog, use our own haze
  varying vec2 vUv;
  const float SIG_C = 22.0; // 1/km, eroded cloud

  ${TOR_FUNCS}
  // ray interval through the tornado's bounding cylinder (t0 > t1 if missed)
  vec2 torHit(vec3 ro, vec3 rd) {
    if (uTorB.w < 0.5) return vec2(1e9, -1e9);
    vec2 c2 = mix(uTorA.xy, vec2(0.0), 0.5);
    float R = max(uTorB.y, uTorC.x * 3.3) + 0.5 * length(uTorA.xy) + 0.75 * uTorA.w + 0.08;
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
    vec2 ndc = vUv * 2.0 - 1.0;
    vec4 vp = uInvProj * vec4(ndc, 1.0, 1.0);
    vec3 rd = normalize(mat3(uCamWorld) * normalize(vp.xyz / vp.w));
    vec3 ro = uCamPos;

    float dpt = texture(tDepth, vUv).x;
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
      float jitter = fract(fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) + uFrame * 0.6180339);
      float cosT = dot(rd, uSun);
      float g1 = 0.6, g2 = -0.25;
      float hg1 = (1.0 - g1*g1) / pow(1.0 + g1*g1 - 2.0*g1*cosT, 1.5);
      float hg2 = (1.0 - g2*g2) / pow(1.0 + g2*g2 - 2.0*g2*cosT, 1.5);
      float phase = mix(hg2, hg1, 0.6) / 12.566 * 5.0;
      if (uDbgV.w > 1.5) phase = 5.0 / 12.566; // debug: isotropic (no silver lining)
      vec3 sunCol = vec3(1.0, 0.9, 0.78) * 3.2;
      vec2 th = torHit(ro, rd);
      float dt = clamp(0.008 * t, 0.03, 0.5);
      t += dt * jitter;
      float lastSig = 0.0, stepSig = 0.0;
      vec3 lastL = vec3(0.0);
      for (int i = 0; i < 320; i++) {
        if (t > tEnd || T < 0.01) break;
        float budget = 1.0 + 3.0 * smoothstep(240.0, 320.0, float(i)); // stretch steps as the budget runs out
        vec3 p = ro + rd * t;
        bool inTor = t >= th.x && t <= th.y;
        dt = clamp(0.008 * t, 0.03, 0.5) * uDbgV.x;
        // in dense cloud and rain, keep each step's optical depth under ~0.6: long steps through the
        // rain-laden body showed their boundaries as faint arcs (horizontal stripes on its sides)
        if (stepSig > 0.0 && uDbgV.w < 0.5) dt = min(dt, max(0.6 / stepSig, 0.02));
        // fine steps near the tornado: about a pixel's footprint, never coarser than r0/3
        if (inTor) {
          // distance-based stepping: fine only close to the funnel or dust surface
          float cell = 2.0 * uTorGrid.z / ${TORGRID.n.toFixed(1)};
          // one minimum step and distances that change smoothly with height: any step-size rule
          // that switches at a fixed height draws a horizontal line through the tornado
          float fineMin = clamp(max(t * 0.0012, cell * 0.8), 0.004, 0.05);
          float yy = clamp(p.y / uTorA.z, 0.0, 1.0);
          vec2 en = vec2(p.x, -p.z);
          float dAx = length(en - torAxis(yy));
          float ds = dAx - torRadius(yy) * 1.4 - 0.02;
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
        vec2 d;
        float low = 0.0;
        if (wF >= 0.999) d = texture(tDensF, fu).rg; // wall cloud etc. are baked in here
        else {
          d = texture(tDens, uvw).rg;
          low = lowCloud(p) * (1.0 - wF);
          if (wF > 0.0) { d = mix(vec2(max(d.r, low), d.g), texture(tDensF, fu).rg, wF); low = 0.0; }
        }
        float cloud = max(d.r, low);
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
          continue;
        }
        float detSun = 1.0, detAmb = 1.0, mott = 1.0;
        if (cloud > 0.0) {
          float cov0 = cloud;
          vec2 e0, e1; float w0;
          flowFrames(vec2(p.x, -p.z), p.y, e0, e1, w0);
          vec3 q0 = vec3(e0.x, p.y - uTime * 0.004, e0.y), q1 = vec3(e1.x, p.y - uTime * 0.004, e1.y);
          // Billowy erosion on the convective towers; smooth, fibrous edges on the anvil.
          float aloft = smoothstep(8.8, 10.0, p.y) * smoothstep(3.0, 6.0, length(vec2(p.x, -p.z) - towerAxis(p.y)));
          // parcel mode: the laminar cloud (base, beaver tail, rain cloud, anvil) gets the anvil's
          // smooth, fibrous texture, not the towers' billows
          if (uParcels > 0.5) aloft = max(aloft, (wF >= 0.999 ? texture(tDensF, fu).b : texture(tDens, uvw).b));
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
          float wT = uParcels > 0.5 ? 0.0 : wF;
          float sc = mix(mix(mix(1.5, 4.0, aloft), 3.2, soft), 0.8, wT);
          vec4 nz = fblend4(texture(tNoise, q0 / sc), texture(tNoise, q1 / sc), w0);
          float det = mix(nz.b, nz.g, aloft);
          // erode mostly at the edges (low coarse coverage), keep cores solid
          float ero = (1.0 - det) * mix(0.6, 0.4, aloft) * mix(1.0, 0.55, soft) * (1.0 - 0.7 * smoothstep(0.5, 1.0, cloud));
          // parcel mode: the fine erosion was a speckle all over the towers; the lobes come from the bake
          // (only where the cloud is thin: eroding solid faces pitted them with dark holes)
          if (uParcels > 0.5) ero *= 0.55 * (1.0 - smoothstep(0.3, 0.85, cov0));
          if (uDbgV.z > 0.5) ero = 0.0;
          cloud = clamp((cloud - ero) / (1.0 - ero), 0.0, 1.0);
          // Low clouds (wall cloud, tail cloud, base): a short self-shadow through the same eroded
          // texture, 80 m toward the sun and up, so each lump has a lit top and a dark underside.
          // That light-and-dark texture is what lets the eye follow the rotation.
          if (wT > 0.0 && p.y < uBaseH + 1.2 && aloft < 0.01) {
            vec3 so = vec3(uSun.x, uSun.y, -uSun.z) * 0.08, uo = vec3(0.0, 0.08, 0.0);
            float ns = fblend(texture(tNoise, (q0 + so) / sc).b, texture(tNoise, (q1 + so) / sc).b, w0);
            float nu = fblend(texture(tNoise, (q0 + uo) / sc).b, texture(tNoise, (q1 + uo) / sc).b, w0);
            float k = 0.6 * (1.0 - 0.7 * smoothstep(0.5, 1.0, cov0));
            float es = (1.0 - ns) * k, eu = (1.0 - nu) * k;
            float cS = clamp((cov0 - es) / (1.0 - es), 0.0, 1.0), cU = clamp((cov0 - eu) / (1.0 - eu), 0.0, 1.0);
            detSun = mix(1.0, exp(-cS * SIG_C * 0.12), wT);
            detAmb = mix(1.0, exp(-cU * SIG_C * 0.065), wT);
          }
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
        float mottW = uParcels > 0.5
          ? smoothstep(9.0, 4.0, length(vec2(p.x, -p.z))) * (1.0 - smoothstep(6.0, 14.0, t))
            * (1.0 - smoothstep(uBaseH + 0.8, uBaseH + 3.0 + 3.0 * smoothstep(0.5, 1.0, uStriation), p.y))
          : step(length(vec2(p.x, -p.z)), 7.0) * step(p.y, uBaseH + 0.4);
        if (mottW > 0.0 && (cloud > 0.0 || fd.x > 0.0)) {
          vec2 m0, m1; float mw;
          flowFrames(vec2(p.x, -p.z), p.y, m0, m1, mw);
          vec3 r0 = vec3(m0.x, p.y - uTime * 0.004, m0.y), r1 = vec3(m1.x, p.y - uTime * 0.004, m1.y);
          float mn = fblend(texture(tNoise, r0 / 0.6).g, texture(tNoise, r1 / 0.6).g, mw);
          float mr = fblend(texture(tNoise, r0 / 1.6).r, texture(tNoise, r1 / 1.6).r, mw);
          mott = mix(0.3, 1.6, smoothstep(0.3, 0.7, 0.6 * mn + 0.4 * mr));
          // smooth striations curving round the mesocyclone (the rotating base's laminar bands)
          float st = striation(vec2(p.x, -p.z), p.y);
          mott *= mix(0.6, 1.35, smoothstep(0.3, 0.7, st));
          // the funnel's own relief carries most of its texture: keep the mottling gentler there
          mott = mix(mott, mix(1.0, mott, 0.5), smoothstep(0.0, 0.4, fd.x));
          // parcel mode: about half the contrast (roughness, not stripes)
          // (a strongly striated (LP) updraft: its bands stand out, to ~6 km above the base)
          mott = mix(1.0, mott, uParcels > 0.5 ? (0.45 + 0.45 * smoothstep(0.5, 1.0, uStriation)) * mottW : mottW);
        }
        if (rain > 0.0) {
          vec2 en = vec2(p.x, -p.z);
          vec2 q = en - vec2(0.18, 0.08) * p.y; // shafts slant with the low-level wind, like the curtains
          // Shafts and streaks in one lookup: curtains ~1.2 km across and ~3 km tall that fall at about
          // the drops' speed (8 m/s) and drift sideways with the low-level wind, so the rain is seen
          // coming down. (The 2.5 x 9 km shafts before were too smooth vertically for their fall to
          // show; an extra streak layer on top cost 12-26 % of the frame rate looking into rain.)
          vec2 qs = q - vec2(0.003, 0.0015) * uTime;
          rain *= 0.35 + 1.3 * texture(tNoise, vec3(qs.x / 1.2, (p.y + uTime * 0.008) / 3.0, qs.y / 1.2)).g;
        }
        // the funnel is cloud too: denser, but lit and coloured the same way
        float cloudSig = max(cloud * SIG_C, fd.x * SIG_F);
        float dust = fd.y;
        float sig = cloudSig + rain + dust * SIG_D;
        if (sig > 0.0005) {
          vec2 lt = wF >= 0.999 ? texture(tLightF, fu).rg
                  : (wF > 0.0 ? mix(texture(tLight, uvw).rg, texture(tLightF, fu).rg, wF) : texture(tLight, uvw).rg);
          float skyRaw = uParcels > 0.5 ? texture(tSky, uvw).r : lt.g;
          // Parcel mode: the first ~450 m toward the sun (and 250 m up for the skylight) measured here,
          // the baked grid only beyond. Read at the sample itself, a sunlit wall fell at a different
          // depth in each 500 m light voxel (1 km for the skylight), so interpolating between a lit
          // voxel outside the cloud and a dark one inside striped the towers in vertical bands, and
          // blocky patches, one voxel wide, all over them from afar.
          if (uParcels > 0.5) {
            float n1 = sampleDens(p + uSun * 0.12).r, n2 = sampleDens(p + uSun * 0.32).r;
            vec3 pf = p + uSun * 0.45;
            vec3 ff = toUVWFine(pf);
            float ltFar = (uUseFine > 0.5 && inFine(ff)) ? texture(tLightF, ff).r : texture(tLight, toUVW(pf)).r;
            lt.r = exp(-(n1 * 0.22 + n2 * 0.23) * 20.0) * ltFar;
            float nu = sampleDens(p + vec3(0.0, 0.25, 0.0)).r;
            skyRaw = texture(tSky, toUVW(p + vec3(0.0, 0.6, 0.0))).r * exp(-nu * 20.0 * 0.4 * 0.18);
          }
          float sunT = lt.r * detSun * mix(1.0, mott, 0.5), ambT = skyRaw * detAmb * mott;
          if (uDbgV.w > 0.5 && uDbgV.w < 1.5) sunT = 0.0; // debug: no direct sun
          if (uDbgV.w > 3.5 && uDbgV.w < 4.5) ambT = 0.0; // debug: no skylight
          if (low > 0.0) {
            // the low features aren't in the baked light: self-shadow them locally
            float l1 = lowCloud(p + uSun * 0.25), l2 = lowCloud(p + vec3(0.0, 0.3, 0.0));
            sunT *= exp(-l1 * SIG_C * 0.25);
            ambT *= exp(-l2 * SIG_C * 0.1);
          }
          if (fd.x + fd.y > 0.0) {
            // the tornado's own shadow on itself, baked with its density this frame
            vec2 tl = texture(tTorL, tu).rg;
            // relief from its own billows: lumps lit on one side, shadowed on the other, turning
            // with the vortex (what makes it read as cloud rather than a smooth shell)
            sunT *= tl.r * torTex;
            ambT *= tl.g * mix(0.55, 1.25, clamp(torTex / 1.4, 0.0, 1.0));
          }
          float hf = smoothstep(0.0, 11.0, p.y);
          vec3 sky = mix(vec3(0.16, 0.19, 0.24), vec3(0.42, 0.52, 0.68), hf);
          // under the base, light comes in sideways from the bright horizon beyond the storm
          vec3 horizon = vec3(0.4, 0.39, 0.38) * (1.0 - smoothstep(0.3, 3.0, p.y));
          // single scattering follows the phase function; the multiple-scattering fill is isotropic
          // (forward-peaking it made thick cloud glow when looking toward the sun)
          vec3 cloudL0 = sunCol * (phase * sunT + 0.07 * sqrt(sunT)) + sky * (0.12 + 0.88 * ambT);
          // the base stays dark; cloud hanging below it (wall cloud sides, tail cloud, scud) is out
          // in the open and catches side light from the bright horizon
          float hang = smoothstep(0.02, 0.15, uBaseH - p.y);
          // (parcel mode: not added up for hanging cloud. A wall cloud sits deep under the storm, in
          // its shadow, with rain round it: it came out paler than the base above it)
          vec3 cloudL = cloudL0 + horizon * (uParcels > 0.5 ? 0.06 : mix(0.1, 0.25, hang)) * mott;
          // Rain is lit mostly from the side (daylight under the base from beyond the storm) and from
          // above through the cloud. Inside a big heavy core that side light has crossed kilometres
          // of rain and is gone, so the core is dark; light rain downstream, with little rain round
          // it, stays lit and greyer. The side light is cut by the rain round the point: the echo
          // averaged over ~1.5 km, over a ~0.8 km mean depth to the curtain's edge. Raindrops absorb
          // almost nothing and scatter strongly forward (g ~ 0.85), so light diffuses in rather than
          // being cut off: diffuse transmission 1 / (1 + 0.75 (1 - g) tau), not exp(-tau) (which
          // turned the core near-black).
          vec2 enr = vec2(p.x, -p.z);
          float Pbar = 0.25 * (precipAt(enr + vec2(1.5, 0.0)) + precipAt(enr - vec2(1.5, 0.0)) + precipAt(enr + vec2(0.0, 1.5)) + precipAt(enr - vec2(0.0, 1.5)));
          float side = 1.0 / (1.0 + 0.75 * (1.0 - 0.85) * rainSigma(Pbar) * 0.8);
          vec3 rainL = (sunCol * sunT * 0.1 + sky * (0.2 + 0.8 * ambT) * mix(0.45, 1.0, side) + horizon * 0.5 * side) * vec3(0.42, 0.46, 0.52);
          // parcel mode: under a storm the rain gets little light (the storm above takes the sky, the
          // rain round it the horizon), so a core reads as a dark blue-grey wall; lit as before it
          // matched the haze behind it and read as faint mist although it was opaque
          if (uParcels > 0.5) rainL *= mix(0.45, 0.8, side) * mix(0.7, 1.0, ambT);
          // Hail: the largest stones fall nearest the updraft, on the core's southern edge. Large ice
          // scatters more and absorbs less than rain, so that shaft reads paler, and, lit by light
          // that has crossed the deep storm, greenish.
          {
            vec2 hc = mix(uCoreP, uUp, 0.45), dh = vec2(p.x, -p.z) - hc;
            rainL *= mix(vec3(1.0), vec3(1.1, 1.2, 1.02), exp(-dot(dh, dh) / 2.5)); // a hint, not a green wall
          }
          // dust: brown-grey, darker and redder low down where the soil and debris are thickest
          vec3 dustL = (sunCol * sunT * phase * 0.6 + sky * (0.3 + 0.7 * ambT) + horizon * 0.25) * mix(vec3(0.42, 0.31, 0.2), vec3(0.5, 0.43, 0.36), smoothstep(0.0, 0.5, p.y));
          // The funnel is the same condensate as the wall cloud it hangs from: one lighting rule for
          // both. Its darker look comes from its own depth and self-shadow, not a separate tint.
          // The funnel is lit mostly by side light from the horizon under the storm, so its billow
          // relief has to shade all of its light, not only the (nearly absent) direct sun.
          float tShade = (fd.x + fd.y > 0.0) ? mix(0.62, 1.2, clamp(torTex / 1.4, 0.0, 1.0)) : 1.0;
          // relief applies to everything inside the funnel's footprint (wall cloud included),
          // fading in with the funnel's density rather than switching on with the cloud mix
          vec3 cL = cloudL * mix(1.0, tShade, smoothstep(0.0, 0.35, fd.x));
          vec3 dL = mix(dustL, cloudL, smoothstep(0.35, 1.0, p.y / max(uTorC.y, 1e-3))) * tShade;
          vec3 L = (cL * cloudSig + rainL * rain + dL * dust * SIG_D) / sig;
          if (uDbgV.w > 2.5 && uDbgV.w < 3.5) L = vec3(sunT * 0.3, ambT * 0.3, 0.0); // debug: the baked light (red sun, green sky)
          if (uDbgV.w > 4.5) L = vec3(0.25); // debug: density only (flat grey, no lighting)
          // aerial perspective: the same fog the host scene puts on its ground, so cloud and ground
          // at the same distance fade together (otherwise they separate into hard layers)
          if (uFogVolKm.y > 0.0) L = mix(L, uFogVol, clamp((t - uFogVolKm.x) / (uFogVolKm.y - uFogVolKm.x), 0.0, 1.0));
          else L = mix(L, vec3(0.55, 0.60, 0.66), 1.0 - exp(-t / 180.0));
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
    float D = wSum > 0.02 ? dSum / wSum : min(tEnd, 150.0);
    vec4 pc = uPrevViewProj * vec4((ro + rd * D) * 1000.0, 1.0);
    vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
    float w = uHistW * (1.0 - 0.7 * clamp(torSeen * 2.0, 0.0, 1.0));
    if (pc.w <= 0.0 || any(lessThan(puv, vec2(0.0))) || any(greaterThan(puv, vec2(1.0)))) w = 0.0;
    // no history where what the ray stops at changed (a debris piece flew in or out of this
    // pixel): blended, the hole it cut in the cloud last frame lingered as a trail behind it
    if (uDepPrevOn > 0.5) {
      float pd = texture(tDepPrev, puv).r, cd = min(sceneT, 1e4);
      if (abs(pd - cd) > 0.08 * min(pd, cd) + 0.01) w = 0.0;
    }
    vec4 hist = texture(tHist, puv);
    // limit how far history may differ (keeps moving edges from ghosting)
    hist = clamp(hist, cur - vec4(0.2, 0.2, 0.2, 0.15), cur + vec4(0.2, 0.2, 0.2, 0.15));
    gl_FragColor = mix(cur, hist, w);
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
