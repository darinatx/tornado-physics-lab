/**
 * Condensation funnel mesh (Spec 06 v1.2). Its shape comes from funnelRadius() (physics);
 * the shader adds streaks that rotate at the core's angular rate V_max / R_max. Since v1.24 it is
 * drawn from the inflow's air (REND-23), over a dust shell by the dust-lifting rule (REND-24).
 */
import * as THREE from "three";
import { funnelBottom, funnelRadius, subvortexTubeRadius } from "../core/wind/condensation";
import { MULTI_VORTEX } from "../config/wind";
import { RENDER } from "../config/render";
import type { Terrain } from "../core/terrain/roughness";
import type { TornadoState } from "../core/wind/types";
import { debrisRadius, debrisTop, dustStrength, funnelAir, funnelFlare, groundWindPeak, trailAngle, vortexDust } from "./funnelAir";
import type { FunnelAir } from "./funnelAir";
import { Turning } from "./turning";

const NZ = 64; // rings
const NA = 72; // segments around

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vWorld;
  #include <common>
  #include <fog_pars_vertex>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vUv = uv;
    vN = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <logdepthbuf_vertex>
    #include <fog_vertex>
  }
`;

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; }
    return s;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uSpin;
  uniform float uOpacity;
  uniform vec3 uColor;
  uniform vec3 uDust;
  uniform vec3 uLight;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  #include <logdepthbuf_pars_fragment>

  ${NOISE}

  void main() {
    #include <logdepthbuf_fragment>
    float u = vUv.x - uSpin;
    float ang = 6.2831853 * u;
    // Seamless around the funnel: sample noise on a circle, sheared with height (helical).
    vec2 q = vec2(cos(ang), sin(ang)) * 2.2 + vec2(vUv.y * 5.0, -vUv.y * 3.0);
    float n = fbm(q * 1.7);
    float streak = 0.5 + 0.5 * sin(6.2831853 * (u * 7.0) + vUv.y * 18.0 + n * 3.0);
    float shade = mix(0.72, 1.12, n) * (0.88 + 0.12 * streak);

    float lambert = 0.55 + 0.45 * max(dot(normalize(vN), normalize(uLight)), 0.0);
    vec3 col = mix(uColor, uDust, smoothstep(0.35, 0.0, vUv.y)) * shade * lambert;

    vec3 viewDir = normalize(cameraPosition - vWorld);
    float rim = abs(dot(normalize(vN), viewDir));
    float alpha = uOpacity * (0.45 + 0.55 * rim);
    alpha *= smoothstep(0.0, 0.05, vUv.y);           // soft tip
    alpha *= 1.0 - smoothstep(0.55, 0.97, vUv.y);    // merge into the cloud base
    alpha *= 0.75 + 0.35 * n;

    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** The dust and debris lofted by the corner flow (REND-24): soft, turning with the core, denser
 *  where the eye looks through more of it, its top torn. */
const dustFragment = /* glsl */ `
  uniform float uSpin;
  uniform float uOpacity;
  uniform float uRise;
  uniform vec3 uDust;
  uniform vec3 uLight;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  #include <logdepthbuf_pars_fragment>
  ${NOISE}
  void main() {
    #include <logdepthbuf_fragment>
    float u = vUv.x - uSpin;
    float ang = 6.2831853 * u;
    vec2 q = vec2(cos(ang), sin(ang)) * 1.6 + vec2(vUv.y * 3.0 - uRise, -vUv.y * 2.0);
    float n = fbm(q * 1.8);
    float streak = 0.5 + 0.5 * sin(6.2831853 * u * 5.0 + vUv.y * 9.0 + n * 4.0);
    float lambert = 0.6 + 0.4 * max(dot(normalize(vN), normalize(uLight)), 0.0);
    vec3 col = uDust * mix(0.7, 1.15, n) * lambert;
    float rim = abs(dot(normalize(vN), normalize(cameraPosition - vWorld)));
    float a = uOpacity * pow(rim, 1.5) * smoothstep(0.2, 0.75, n + 0.25 * streak);
    a *= 1.0 - smoothstep(0.35, 0.95, vUv.y + (n - 0.5) * 0.6); // torn top
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export interface Funnel {
  readonly mesh: THREE.Mesh;
  /** The suction vortices' tubes (REND-20) and their dust whirls (REND-25), children of `mesh`. */
  readonly tubes: readonly THREE.Mesh[];
  readonly whirls: readonly THREE.Mesh[];
  /** REND-23: the inflow's dew-point depression (°C), the Display setting. */
  setInflow(dpd: number): void;
  update(s: TornadoState, cloudBase: number, time: number, terrain?: Terrain): void;
}

/** A lathe mesh of `nz` rings × `na` segments, uv.y up its height. */
function lathe(nz: number, na: number, material: THREE.Material): { mesh: THREE.Mesh; pos: Float32Array } {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(nz * (na + 1) * 3);
  const uv = new Float32Array(nz * (na + 1) * 2);
  const idx: number[] = [];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j <= na; j++) {
      const v = k * (na + 1) + j;
      uv[v * 2] = j / na;
      uv[v * 2 + 1] = k / (nz - 1);
      if (k < nz - 1 && j < na) idx.push(v, v + na + 1, v + 1, v + na + 1, v + na + 2, v + 1);
    }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, pos };
}

/** Set ring k of a lathe to a circle of radius r at height y round (cx, cz). */
function ring(pos: Float32Array, na: number, k: number, cx: number, y: number, cz: number, r: number): void {
  for (let j = 0; j <= na; j++) {
    const a = (j / na) * Math.PI * 2;
    const v = (k * (na + 1) + j) * 3;
    // Increasing a = counter-clockwise seen from above (rotation about +Y).
    pos[v] = cx + r * Math.cos(a);
    pos[v + 1] = y;
    pos[v + 2] = cz - r * Math.sin(a);
  }
}

const SZ = 20; // dust shell rings
const SA = 48; // and segments
const WZ = 8; // a vortex's dust whirl
const WA = 16;

export function createFunnel(): Funnel {
  const turning = new Turning();
  const verts = NZ * (NA + 1);
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const idx: number[] = [];
  for (let k = 0; k < NZ; k++) {
    for (let j = 0; j <= NA; j++) {
      const v = k * (NA + 1) + j;
      uv[v * 2] = j / NA;
      uv[v * 2 + 1] = k / (NZ - 1);
      if (k < NZ - 1 && j < NA) {
        const a = v;
        const b = v + NA + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uSpin: { value: 0 },
        uOpacity: { value: 0.92 },
        uColor: { value: new THREE.Color(0xa3a9b0) },
        uDust: { value: new THREE.Color(0x7d6e5c) },
        uLight: { value: new THREE.Vector3(-0.6, 0.5, 0.4) },
      },
    ]),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  // Suction vortices' tubes (Spec 06 v1.22, REND-20), children of the funnel so they show and hide
  // with it, on the same material
  const tubes = Array.from({ length: MULTI_VORTEX.countMax }, () => createTube(material));
  for (const t of tubes) mesh.add(t.mesh);

  // REND-24: the dust and debris the corner flow lofts, a shell round the core under the funnel,
  // and a whirl at each suction vortex's foot; drawn over the funnel (they wrap its lower part)
  const dustMat = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: dustFragment,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uSpin: { value: 0 },
        uOpacity: { value: 0 },
        uRise: { value: 0 },
        uDust: { value: new THREE.Color(0x6e5f4e) },
        uLight: { value: new THREE.Vector3(-0.6, 0.5, 0.4) },
      },
    ]),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  const sheath = lathe(SZ, SA, dustMat);
  const whirls = Array.from({ length: MULTI_VORTEX.countMax }, () => lathe(WZ, WA, dustMat));
  for (const w of [sheath, ...whirls]) {
    w.mesh.renderOrder = 1;
    mesh.add(w.mesh);
  }
  let dpd: number = RENDER.inflowDpd.default;

  return {
    mesh,
    tubes: tubes.map((t) => t.mesh),
    whirls: whirls.map((w) => w.mesh),
    setInflow(v) {
      dpd = v;
    },
    update(s, cloudBase, time, terrain = "open") {
      // solid-body rotation of the core, added up (REND-70); in turns
      const spin = turning.to(time, (s.rotation * s.vMax) / Math.max(s.rMax, 1)) / (2 * Math.PI);
      const air = funnelAir(s, cloudBase, dpd);
      const bottom = funnelBottom(air.parent, air.level);
      if (s.vMax < 1) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      // the funnel itself: none when the inflow's deficit can't condense any of it
      const funnelOn = bottom < air.level - 10;
      material.visible = funnelOn;
      const R = Math.max(s.rMax, 1);
      // Above ~1.6·R_max the funnel blends into the cloud: its flare eases toward that (REND-28).
      const cap = 1.6 * R;
      const tips = tubes.map((t, i) => (funnelOn ? t.update(s, i, air, cloudBase) : t.hide()));
      // the dust: strength from the ground wind (the tracers' lifting rule), its top toward the tip
      const k = dustStrength(groundWindPeak(s, terrain));
      const topD = debrisTop(R, funnelOn ? bottom : cloudBase, cloudBase, k);
      sheath.mesh.visible = k > 0;
      if (k > 0) {
        const hTop = 1.45 * topD;
        for (let j = 0; j < SZ; j++) {
          const h = hTop * Math.pow(j / (SZ - 1), 1.3);
          const rf = funnelOn && h >= bottom ? funnelFlare(h, air, cap) : 0;
          ring(sheath.pos, SA, j, s.center.x, h, s.center.z, Math.max(debrisRadius(R, h, topD), rf));
        }
        sheath.mesh.geometry.attributes.position!.needsUpdate = true;
        sheath.mesh.geometry.computeVertexNormals();
      }
      const sv = s.subvortices;
      whirls.forEach((w, i) => {
        const kw = sv && sv.weight > 0 && i < sv.count ? vortexDust(s, i) : 0;
        w.mesh.visible = kw > 0;
        if (!(kw > 0) || !sv) return;
        // rising to meet its tube (30 m into it), or 4·r_c where it has none
        const tip = tips[i]!;
        const top = Number.isFinite(tip) ? Math.min(tip + 30, 0.9 * cloudBase) : 4 * sv.coreRadius;
        const rc = sv.coreRadius;
        for (let j = 0; j < WZ; j++) {
          const h = 1.4 * top * (j / (WZ - 1));
          const ta = trailAngle(s, h);
          const x = sv.x[i]! * Math.cos(ta) - sv.z[i]! * Math.sin(ta);
          const z = sv.x[i]! * Math.sin(ta) + sv.z[i]! * Math.cos(ta);
          ring(w.pos, WA, j, s.center.x + x, h, s.center.z + z, 1.5 * rc * (1 + (0.5 * h) / top));
        }
        w.mesh.geometry.attributes.position!.needsUpdate = true;
        w.mesh.geometry.computeVertexNormals();
      });
      dustMat.uniforms.uOpacity!.value = 0.85 * k;
      dustMat.uniforms.uSpin!.value = spin;
      dustMat.uniforms.uRise!.value = time * 0.15;
      if (!funnelOn) return;
      for (let k = 0; k < NZ; k++) {
        const t = k / (NZ - 1);
        // Denser rings near the tip, where the shape changes fastest.
        const z = bottom + (cloudBase - bottom) * Math.pow(t, 1.4);
        const r = Math.max(funnelFlare(z, air, cap), t === 0 ? 0 : 0.5);
        // Gentle sway, strongest near the tip.
        const sway = 0.06 * R * (1 - t);
        const ox = sway * Math.sin(time * 0.37 + t * 2.5);
        const oz = sway * Math.cos(time * 0.29 + t * 3.1);
        for (let j = 0; j <= NA; j++) {
          const a = (j / NA) * Math.PI * 2;
          const v = (k * (NA + 1) + j) * 3;
          // Increasing a = counter-clockwise seen from above (rotation about +Y).
          pos[v] = s.center.x + ox + r * Math.cos(a);
          pos[v + 1] = z;
          pos[v + 2] = s.center.z + oz - r * Math.sin(a);
        }
      }
      geo.attributes.position!.needsUpdate = true;
      geo.computeVertexNormals();
      material.uniforms.uSpin!.value = spin;
    },
  };
}

const TZ = 24; // rings per tube
const TA = 24; // segments around

/** One suction vortex's condensation tube (REND-20): rings at heights from its lowest condensation
 *  up into the parent's funnel, each the radius `subvortexTubeRadius` gives there for the inflow's
 *  air (REND-23), round where the vortex's foot was as the updraft carried the tube up (REND-25).
 *  Hidden where the vortex has none. `update` returns its tip's height (m; Infinity: hidden). */
function createTube(material: THREE.ShaderMaterial): { mesh: THREE.Mesh; update(s: TornadoState, i: number, air: FunnelAir, cloudBase: number): number; hide(): number } {
  const { mesh, pos } = lathe(TZ, TA, material);
  const hide = () => {
    mesh.visible = false;
    return Infinity;
  };
  return {
    mesh,
    hide,
    update(s, i, air, cloudBase) {
      const sv = s.subvortices;
      if (!sv || !(sv.weight > 0) || i >= sv.count) return hide();
      const H = air.level;
      // its lowest condensation, to 1 m (at and above the level the whole air is cloud)
      const has = (z: number) => subvortexTubeRadius(z, s, i, H, air.parent) > 0;
      let lo = 0;
      let hi = H;
      if (!has(0)) {
        while (hi - lo > 1) {
          const mid = (lo + hi) / 2;
          if (has(mid)) hi = mid;
          else lo = mid;
        }
        lo = hi;
      }
      // up to where the parent's funnel takes in its centre (a little into it); above, it is inside
      const inside = (z: number) => funnelRadius(z, air.parent, H) >= sv.orbitRadius;
      let a = lo;
      let b = H;
      if (inside(a)) b = a;
      else
        while (b - a > 1) {
          const mid = (a + b) / 2;
          if (inside(mid)) b = mid;
          else a = mid;
        }
      const top = Math.min(cloudBase, b + 0.1 * (cloudBase - b));
      if (top <= lo + 1) return hide();
      mesh.visible = true;
      for (let k = 0; k < TZ; k++) {
        const t = k / (TZ - 1);
        const z = lo + (top - lo) * Math.pow(t, 1.4);
        const r = Math.max(subvortexTubeRadius(z, s, i, H, air.parent), t === 0 ? 0 : 0.3);
        const ta = trailAngle(s, z);
        const x = sv.x[i]! * Math.cos(ta) - sv.z[i]! * Math.sin(ta);
        const zz = sv.x[i]! * Math.sin(ta) + sv.z[i]! * Math.cos(ta);
        ring(pos, TA, k, s.center.x + x, z, s.center.z + zz, r);
      }
      mesh.geometry.attributes.position!.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      return lo;
    },
  };
}
