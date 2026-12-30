/**
 * Drawing the ground damage tracks (Spec 19): each track tile becomes one row of an atlas
 * texture (32 × 32 cells flattened to 1024 texels, so a tile uploads as one contiguous range),
 * and an index texture maps world tiles to atlas rows. The ground material samples both. Reads
 * the track only.
 */
import * as THREE from "three";
import { TRACK_DRAW } from "../config/render";
import type { GroundTrack, TrackTile } from "../sim/groundTrack";
import { IS_CROP, IS_TURF, strengthsOf, TRACK_TILE_M } from "../sim/groundTrack";
import { TRACK } from "../config/terrain";
import type { SendRows } from "./uploads";

/** How the track is drawn (Spec 19): flattened vegetation lightens and streaks, soil shows
 *  through as the scour dose builds, debris marks darken. All continuous, per cell. */
export const TRACK_COLOR = {
  /** Lightening of fully flattened vegetation (exposed stems and leaf undersides). */
  flatten: 0.18,
  /** Straw tint of crops flattened well past lodging (broken stalks), mottled. */
  straw: 0.22,
  /** Flattened lawn: the shift toward pale, yellowish green (blade undersides and thatch) and
   *  the strength of its lay lines. Lawn is brighter than crops, so lightening alone barely shows. */
  lawnPale: 0.45,
  lawnStreak: 0.16,
  lawnPaleColor: "#a6ad72",
  /** Darkest a debris mark draws (fraction toward the mark colour). */
  markMax: 0.55,
  /** Marks on pavement: scuffs, this share of a mark on soil (v1.5; look only). */
  pavedMark: 0.25,
  /** v1.2 scour depth: how much darker the soil draws at the bare-soil dose than at the stripped
   *  dose (fraction): deeper scour strips the crop residue and the dry surface and bares the
   *  darker, moister soil under it; less than a debris mark's darkest. */
  scourDark: 0.4,
  soilColor: "#5d4733",
  strawColor: "#b9a46c",
  markColor: "#33261a",
} as const;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Soil starts to show at 80% of the thinning dose (v1.6; the fringe of thinned, part-exposed
// ground around a scoured core) and is all bare at the bare-soil dose.
const LN_THIN = Math.log(0.8 * TRACK.dose.thinned);
const LN_BARE = Math.log(TRACK.dose.bare);
/** Where the stripped dose falls on the texel's scour scale (the same for every cell: its
 *  erodibility shifts both ends of the log scale alike). */
export const SCOUR_STRIPPED = (Math.log(TRACK.dose.stripped) - LN_THIN) / (LN_BARE - LN_THIN);

/**
 * One tile's texels, RGBA per cell: R = how flattened (0–255, from just below the cell's own
 * lodging threshold), G = direction (0–255), B = mark, up to where it draws darkest, and from 128 on: turf (v1.11), A = how far scoured (0–255: the dose's
 * logarithm from 80% of the thinning dose to the bare dose, against the cell's own
 * erodibility; `soilShade` draws it). Continuous, so edges follow each cell's own strength.
 */
export function trackTexels(t: TrackTile, out = new Uint8Array(t.state.length * 4)): Uint8Array {
  const { kv, ks } = strengthsOf(t);
  for (let c = 0; c < t.state.length; c++) {
    const k = { kv: kv[c]!, ks: ks[c]! };
    const turf = IS_TURF[t.cover[c]!]!;
    const thr = (turf ? TRACK.lawnFlatten : TRACK.cropLodge) * k.kv;
    const flat = turf || IS_CROP[t.cover[c]!] ? smooth(0.85, 1.35, t.peak[c]! / thr) : 0;
    const dose = t.dose[c]!;
    const lnKs = Math.log(k.ks);
    const scour = dose > 0 ? Math.min(1, Math.max(0, (Math.log(dose) - LN_THIN - lnKs) / (LN_BARE - LN_THIN))) : 0;
    out[c * 4] = Math.round(flat * 255);
    out[c * 4 + 1] = t.dir[c]!;
    out[c * 4 + 2] = Math.min(t.mark[c]!, 127) + (turf ? 128 : 0);
    out[c * 4 + 3] = Math.round(scour * 255);
  }
  return out;
}

/** Spec 19 (TERR-23): how a cell scoured `x` of the way (its texel's A / 255) is drawn: the soil
 *  showing (smooth over the whole scale) and, past the stripped dose, its darkening with depth
 *  (v1.2, up to scourDark at the bare dose). The ground shader's are these. */
export function soilShade(x: number): { soil: number; dark: number } {
  return { soil: smooth(0, 1, x), dark: TRACK_COLOR.scourDark * smooth(SCOUR_STRIPPED, 1, x) };
}

/**
 * The peak-wind layer (Spec 19 v1.3, TERR-27): each cell coloured by its stored peak 2 m wind
 * (m/s) on a fixed scale, plasma (perceptually ordered, rising in lightness; the roughness
 * layer's is viridis, so the two can't be mistaken), laid over the ground at `opacity`, fading
 * out below `min` by `fadeFrom`. Peaks are stored to `encodeMax` in one byte (0.4 m/s steps).
 */
export const PEAK_WIND_SCALE = {
  min: 20,
  max: 80,
  fadeFrom: 14,
  encodeMax: 102,
  opacity: 0.85,
  stops: ["#0d0887", "#5302a3", "#8b0aa5", "#b83289", "#db5c68", "#f48849", "#febd2a", "#f0f921"],
} as const;
const PEAK_RGB = PEAK_WIND_SCALE.stops.map((h) => new THREE.Color(h));

/** One tile's peak-wind bytes, one per cell: its peak / encodeMax · 255 (0 = no wind recorded). */
export function peakTexels(t: TrackTile, out = new Uint8Array(t.peak.length)): Uint8Array {
  const k = 255 / PEAK_WIND_SCALE.encodeMax;
  for (let c = 0; c < t.peak.length; c++) out[c] = Math.round(Math.min(Math.max(t.peak[c]!, 0), PEAK_WIND_SCALE.encodeMax) * k);
  return out;
}

/** The layer's colour for a 2 m peak `v` (m/s), linear RGB; clamped to the scale's ends. */
export function peakWindColor(v: number, out = new THREE.Color()): THREE.Color {
  const { min, max } = PEAK_WIND_SCALE;
  const s = (Math.min(Math.max((v - min) / (max - min), 0), 1)) * (PEAK_RGB.length - 1);
  const k = Math.min(Math.floor(s), PEAK_RGB.length - 2);
  return out.copy(PEAK_RGB[k]!).lerp(PEAK_RGB[k + 1]!, s - k);
}

/** How much the layer covers the ground at a 2 m peak `v` (m/s): its opacity from `min` up,
 *  fading to none at `fadeFrom` and below (no wind recorded draws nothing). */
export function peakWindAlpha(v: number): number {
  return v > 0 ? PEAK_WIND_SCALE.opacity * smooth(PEAK_WIND_SCALE.fadeFrom, PEAK_WIND_SCALE.min, v) : 0;
}

const ROW = 1024;
/** No farther than the index tells tiles apart, whichever way the camera goes before they are settled anew (m). */
const MOST_REACH = (TRACK_DRAW.index / 2) * TRACK_TILE_M - TRACK_DRAW.step;

function rowTexture(data: Uint8Array, w: number, h: number, format: THREE.PixelFormat): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, format);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

export class TrackLayer {
  readonly uniforms = {
    trackAtlas: { value: null as unknown as THREE.DataTexture },
    trackIndex: { value: null as unknown as THREE.DataTexture },
    trackRows: { value: 1 },
    trackIdx: { value: new THREE.Vector2(TRACK_DRAW.index, TRACK_TILE_M) }, // size, tile size (m)
    trackPeak: { value: null as unknown as THREE.DataTexture }, // the peak-wind layer's bytes, same rows
    trackPeakOn: { value: 0 },
  };
  private rows = 0;
  private atlas: THREE.DataTexture;
  private peak: THREE.DataTexture;
  /** A larger atlas on its way to the graphics card, `sent` of its rows there; the old one is drawn until all are. */
  private growing: { atlas: THREE.DataTexture; peak: THREE.DataTexture; rows: number; sent: number; keep: number } | null = null;
  private readonly idxData = new Uint8Array(TRACK_DRAW.index ** 2 * 4);
  /** The index's rows to send: from, to. */
  private idxRows: [number, number] = [Infinity, 0];
  private readonly index: THREE.DataTexture;
  private track: GroundTrack | null = null;
  private readonly slot = new Map<TrackTile, number>();
  /** Rows given back, and how many were ever given out. */
  private free: number[] = [];
  private given = 0;
  /** Where the camera was when the tiles within `reach` (m) of it were last settled on. */
  private at: { x: number; z: number } | null = null;
  private reach = MOST_REACH;
  private readonly seen = new Map<TrackTile, number>();
  private seenVersion = -1;
  private lastRound = -Infinity;
  /** This round's changed tiles, by row; the first `done` are drawn. */
  private round: TrackTile[] = [];
  private done = 0;
  private readonly texels = new Uint8Array(ROW * 4);
  private readonly peaks = new Uint8Array(ROW);

  /** `send` puts some rows of a texture on the graphics card. Without it a texture goes whole. `most`: tiles that can have a row. */
  constructor(
    private readonly send: SendRows = (t) => void (t.needsUpdate = true),
    private readonly most: number = TRACK_DRAW.most,
  ) {
    this.index = rowTexture(this.idxData, TRACK_DRAW.index, TRACK_DRAW.index, THREE.RGBAFormat);
    this.index.wrapS = this.index.wrapT = THREE.RepeatWrapping;
    this.uniforms.trackIndex.value = this.index;
    const rows = 64;
    this.atlas = rowTexture(new Uint8Array(ROW * rows * 4), ROW, rows, THREE.RGBAFormat);
    this.peak = rowTexture(new Uint8Array(ROW * rows), ROW, rows, THREE.RedFormat);
    this.use(rows);
  }

  get bytes(): number {
    return [this.atlas, this.peak, this.index, this.growing?.atlas, this.growing?.peak].reduce((n, t) => n + ((t?.image.data as Uint8Array | undefined)?.byteLength ?? 0), 0);
  }

  private use(rows: number): void {
    this.rows = rows;
    this.uniforms.trackAtlas.value = this.atlas;
    this.uniforms.trackPeak.value = this.peak;
    this.uniforms.trackRows.value = rows;
  }

  /** Room for `slots` tiles and some more: the same rows in larger textures, which start empty on the graphics card. */
  private grow(slots: number): void {
    let rows = this.rows;
    while (rows < slots) rows *= 2;
    const larger = (t: THREE.DataTexture, bytes: number, format: THREE.PixelFormat) => {
      const data = new Uint8Array(ROW * rows * bytes);
      data.set(t.image.data as Uint8Array);
      const o = rowTexture(data, ROW, rows, format);
      o.source.dataReady = false;
      return o;
    };
    this.growing = { atlas: larger(this.atlas, 4, THREE.RGBAFormat), peak: larger(this.peak, 1, THREE.RedFormat), rows, sent: 0, keep: this.rows };
  }

  /** Some more rows of the larger atlas; the last ones put it in use. */
  private fill(g: NonNullable<TrackLayer["growing"]>): void {
    const to = Math.min(g.keep, g.sent + TRACK_DRAW.rows * 2);
    this.send(g.atlas, g.sent, to);
    this.send(g.peak, g.sent, to);
    g.sent = to;
    if (to < g.keep) return;
    // (From here on it can go whole: after a lost graphics context.)
    g.atlas.source.dataReady = g.peak.source.dataReady = true;
    this.atlas.dispose();
    this.peak.dispose();
    [this.atlas, this.peak, this.growing] = [g.atlas, g.peak, null];
    this.use(g.rows);
  }

  /** After a lost graphics context: three.js sends the textures in use again, whole; one still on its way starts over. */
  restored(): void {
    if (this.growing) this.growing.sent = 0;
  }

  /** Show the peak-wind layer (Spec 19 v1.3); its bytes are sent only while it is on. */
  setPeakWind(on: boolean): void {
    const v = on ? 1 : 0;
    if (v === this.uniforms.trackPeakOn.value) return;
    this.uniforms.trackPeakOn.value = v;
    if (on) this.peak.needsUpdate = true;
  }

  /** Is a tile within `reach` of where the camera was? */
  private near(t: TrackTile): boolean {
    const half = TRACK_TILE_M / 2;
    return !this.at || Math.max(Math.abs(t.ti * TRACK_TILE_M + half - this.at.x), Math.abs(t.tj * TRACK_TILE_M + half - this.at.z)) < this.reach;
  }

  /** The changed tiles among those that have a row, or get one now: all within reach of the camera, which is less far if they are more than `most`. */
  private changed(track: GroundTrack): TrackTile[] {
    let near = track.list.filter((t) => this.near(t));
    while (near.length > this.most) {
      this.reach *= 0.95;
      near = near.filter((t) => this.near(t));
    }
    for (const [t, s] of this.slot) {
      if (this.near(t)) continue;
      this.slot.delete(t);
      this.free.push(s);
      if (this.seen.delete(t)) this.point(t, null);
    }
    const round = near.filter((t) => this.seen.get(t) !== t.version);
    for (const t of round) if (!this.slot.has(t)) this.slot.set(t, this.free.pop() ?? this.given++);
    // (New tiles have the last rows, so neighbors in the list are neighbors in the atlas.)
    return round.sort((a, b) => this.slot.get(a)! - this.slot.get(b)!);
  }

  /** Called at every draw: bring the textures nearer to the track, a part of the changed tiles at a time (Spec 06, REND-43); of a long path, those of
   *  its tiles that are nearest to the camera, `eye` (REND-56). */
  sync(track: GroundTrack | null, eye: { x: number; z: number } | null = null): void {
    if (track !== this.track) {
      this.track = track;
      this.slot.clear();
      this.seen.clear();
      this.free = [];
      this.given = 0;
      this.at = null;
      this.reach = MOST_REACH;
      this.round = [];
      this.done = 0;
      this.seenVersion = -1;
      this.lastRound = -Infinity;
      this.idxData.fill(0);
      this.index.needsUpdate = true;
    }
    if (this.growing) return this.fill(this.growing);
    if (!track) return;
    if (this.done >= this.round.length) {
      const now = performance.now();
      const came = !!eye && !(this.at && Math.hypot(eye.x - this.at.x, eye.z - this.at.z) < TRACK_DRAW.step);
      if ((track.version === this.seenVersion && !came) || now - this.lastRound < TRACK_DRAW.everyMs) return;
      if (came) [this.at, this.reach] = [{ x: eye.x, z: eye.z }, MOST_REACH];
      this.lastRound = now;
      this.seenVersion = track.version;
      this.round = this.changed(track);
      this.done = 0;
      this.sendIndex();
      if (this.given > this.rows) return this.grow(this.given);
    }
    const to = Math.min(this.round.length, this.done + Math.min(TRACK_DRAW.rows, Math.ceil(this.round.length / TRACK_DRAW.over)));
    const [atlas, peak] = [this.atlas.image.data as Uint8Array, this.peak.image.data as Uint8Array];
    let [from, last] = [-1, -1];
    const put = () => {
      if (from < 0) return;
      this.send(this.atlas, from, last + 1);
      if (this.uniforms.trackPeakOn.value) this.send(this.peak, from, last + 1);
    };
    for (; this.done < to; this.done++) {
      const t = this.round[this.done]!;
      const s = this.slot.get(t)!;
      if (!this.seen.has(t)) this.point(t, s);
      this.seen.set(t, t.version);
      atlas.set(trackTexels(t, this.texels), s * ROW * 4);
      peak.set(peakTexels(t, this.peaks), s * ROW);
      // (A few rows between two that changed go along: cheaper than another call.)
      if (from >= 0 && s - last > 8) {
        put();
        from = s;
      } else if (from < 0) from = s;
      last = s;
    }
    put();
    this.sendIndex();
  }

  /** Tell the ground's shader which row of the atlas a tile has (null: none any more). */
  private point(t: TrackTile, s: number | null): void {
    const n = TRACK_DRAW.index;
    const row = t.tj & (n - 1);
    this.idxData.set(s === null ? [0, 0, 0, 0] : [s & 255, (s >> 8) & 255, 255, 255], ((t.ti & (n - 1)) + row * n) * 4);
    this.idxRows = [Math.min(this.idxRows[0], row), Math.max(this.idxRows[1], row + 1)];
  }
  private sendIndex(): void {
    const [from, to] = this.idxRows;
    if (from < to) this.send(this.index, from, to);
    this.idxRows = [Infinity, 0];
  }

  /** GLSL for the ground material: tints diffuseColor by the track at world (x, z). */
  static readonly glslHead = `
uniform sampler2D trackAtlas;
uniform sampler2D trackIndex;
uniform float trackRows;
uniform vec2 trackIdx;
uniform sampler2D trackPeak;
uniform float trackPeakOn;
// The peak-wind layer's scale (Spec 19 v1.3; peakWindColor).
vec3 peakRamp(float v) {
  float s = clamp((v - ${PEAK_WIND_SCALE.min.toFixed(1)}) / ${(PEAK_WIND_SCALE.max - PEAK_WIND_SCALE.min).toFixed(1)}, 0.0, 1.0) * ${(PEAK_RGB.length - 1).toFixed(1)};
  vec3 c = vec3(${hexVec(PEAK_WIND_SCALE.stops[0])});
${PEAK_WIND_SCALE.stops.slice(1).map((h, i) => `  c = mix(c, vec3(${hexVec(h)}), clamp(s - ${i.toFixed(1)}, 0.0, 1.0));`).join("\n")}
  return c;
}
float trackHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// paved: how much of the pixel is pavement, which has no plants to flatten or soil to show (v1.5). lawn: how much of it is mowed; below 0: as the track's own cells have it (v1.11).
vec3 trackTint(vec3 base, vec2 wxz, float lawn, float paved) {
  vec2 tc = floor(wxz / trackIdx.y);
  vec4 e = texture2D(trackIndex, (tc + 0.5) / trackIdx.x);
  if (e.b < 0.5) return base;
  float slot = floor(e.r * 255.0 + 0.5) + 256.0 * floor(e.g * 255.0 + 0.5);
  vec2 cell = floor((wxz - tc * trackIdx.y) / 2.0);
  float u = (cell.x + cell.y * 32.0 + 0.5) / 1024.0;
  vec4 t = texture2D(trackAtlas, vec2(u, (slot + 0.5) / trackRows));
  float turf = step(0.5, t.b);
  float marked = t.b - turf * ${(128 / 255).toFixed(6)};
  if (lawn < 0.0) lawn = turf;
  vec3 c = base;
  float lay = t.r * (1.0 - paved);
  if (lay > 0.0) {
    // Flattened vegetation: lighter, streaked along the direction it lies.
    float a = t.g * 6.2831853;
    vec2 across = vec2(-sin(a), cos(a));
    float streak = 0.5 + 0.5 * sin(dot(wxz, across) * 7.85);
    c *= 1.0 + lay * (1.0 - lawn) * (${TRACK_COLOR.flatten.toFixed(3)} + 0.07 * (streak - 0.5));
    // Flattened lawn: paler and yellower, with clear lay lines.
    float lawnLay = lay * lawn;
    c = mix(c, vec3(${hexVec(TRACK_COLOR.lawnPaleColor)}) * (1.0 + ${TRACK_COLOR.lawnStreak.toFixed(2)} * (streak - 0.5)), ${TRACK_COLOR.lawnPale.toFixed(2)} * lawnLay);
    // Broken stalks: a faint straw mottle over ~6 m patches, crops only.
    float mott = trackHash(floor(wxz / 6.0));
    c = mix(c, vec3(${hexVec(TRACK_COLOR.strawColor)}), ${TRACK_COLOR.straw.toFixed(3)} * smoothstep(0.75, 1.0, lay) * mott * (1.0 - lawn));
  }
  // Soil showing through, with a little patch-to-patch variation in its colour, darker the
  // deeper it is scoured past the stripped dose (v1.2; soilShade).
  float deep = ${TRACK_COLOR.scourDark.toFixed(3)} * smoothstep(${SCOUR_STRIPPED.toFixed(4)}, 1.0, t.a);
  c = mix(c, vec3(${hexVec(TRACK_COLOR.soilColor)}) * (0.9 + 0.2 * trackHash(floor(wxz / 4.0))) * (1.0 - deep), smoothstep(0.0, 1.0, t.a) * 0.95 * (1.0 - paved));
  c = mix(c, vec3(${hexVec(TRACK_COLOR.markColor)}), min(marked * 2.0, ${TRACK_COLOR.markMax.toFixed(2)}) * (1.0 - ${(1 - TRACK_COLOR.pavedMark).toFixed(2)} * paved));
  // The peak-wind layer (v1.3; peakWindColor, peakWindAlpha).
  if (trackPeakOn > 0.5) {
    float pk = texture2D(trackPeak, vec2(u, (slot + 0.5) / trackRows)).r * ${PEAK_WIND_SCALE.encodeMax.toFixed(1)};
    c = mix(c, peakRamp(pk), ${PEAK_WIND_SCALE.opacity.toFixed(2)} * smoothstep(${PEAK_WIND_SCALE.fadeFrom.toFixed(1)}, ${PEAK_WIND_SCALE.min.toFixed(1)}, pk));
  }
  return c;
}`;
}

/** A hex colour as linear-space GLSL vec3 components. */
function hexVec(hex: string): string {
  const c = new THREE.Color(hex);
  return `${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)}`;
}
