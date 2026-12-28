/**
 * Stripped leaves (Spec 15 v1.8, TREE-17): tracers released from a crown as it loses its leaves,
 * carried by the wind field with a leaf's settling speed, lying where they land. Each stands for
 * its share of the leaves stripped (fines' rule). The view's own: seeded here, no load, no
 * collisions (decision 27), like the dust (Spec 06).
 */
import * as THREE from "three";
import { windAt } from "../core/wind/windField";
import type { TornadoState } from "../core/wind/types";
import type { Terrain } from "../core/terrain/roughness";
import { LEAVES } from "../config/trees";
import { createRng } from "../sim/rng";
import { HIDDEN_Y } from "./tracers";
import type { LeafLoss } from "./trees";
import { markSlots } from "./uploads";

const FREE = 0;
const FLYING = 1;
const LANDED = 2;
/** Height a landed leaf lies at (m): just above the ground. */
const REST_Y = 0.05;
/** A flying leaf farther than this from the core (m) has left the scene. */
const FAR = 8000;
/** Advection substep at most (s), as the dust's; and how long a leaf goes on in the wind it was given (Spec 15 v1.23). */
const MAX_SUBSTEP = 0.05;
/** The leaves are given theirs in this many turns, spread over that time. */
const TURNS = 64;

export class LeafField {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  readonly state: Uint8Array;
  /** Tracers in use at most (a tier's cap; render only). */
  limit: number;
  private readonly rng: () => number;
  /** Where the search for the next slot starts: round the slots in order, so the oldest landed
   *  tracers are reused first. */
  private next = 0;
  /** Fractional tracers owed, carried between losses so small losses add up. */
  private owed = 0;
  /** Highest slot in use (+1): what needs drawing. */
  inUse = 0;
  /** The wind each flying leaf is in (m/s; not a number for one that is new). */
  private readonly wind: Float32Array;
  /** Sim time flown since the start (s). */
  private flown = 0;
  /** Times the wind was looked up (tests). */
  lookups = 0;

  constructor(
    readonly count: number,
    private readonly seed = 0x1eaf,
  ) {
    this.positions = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    this.state = new Uint8Array(count);
    this.wind = new Float32Array(count * 3);
    this.limit = count;
    this.rng = createRng(seed);
    this.clear();
  }

  clear(): void {
    this.state.fill(FREE);
    for (let i = 0; i < this.count; i++) this.positions[i * 3 + 1] = HIDDEN_Y;
    this.next = 0;
    this.owed = 0;
    this.inUse = 0;
    this.flown = 0;
  }

  /** Flying tracers now. */
  get flying(): number {
    let n = 0;
    for (let i = 0; i < this.inUse; i++) if (this.state[i] === FLYING) n++;
    return n;
  }

  get landedCount(): number {
    let n = 0;
    for (let i = 0; i < this.inUse; i++) if (this.state[i] === LANDED) n++;
    return n;
  }

  /** The slot for a new tracer: the next within the limit that isn't flying (−1: all are). */
  private take(): number {
    for (let k = 0; k < this.limit; k++) {
      if (this.next >= this.limit) this.next = 0;
      const i = this.next++;
      if (this.state[i] !== FLYING) return i;
    }
    return -1;
  }

  /** Release one update's losses. A flying leaf is never cut short: with fewer slots than leaves,
   *  every tree's are thinned alike (each tracer stands for more), so the leaves aloft stay a fair
   *  sample of the real ones, those carried up the funnel too. */
  release(losses: readonly LeafLoss[]): void {
    if (!losses.length) return;
    let want = 0;
    for (const l of losses) want += l.area * LEAVES.tracersPerM2;
    let room = 0;
    for (let i = 0; i < this.limit; i++) if (this.state[i] !== FLYING) room++;
    for (const l of losses) this.emit(l, Math.min(1, room / want));
  }

  /** Release the leaves of one tree's loss: LEAVES.tracersPerM2 per m² stripped, times the share
   *  there is room for, from points spread through its crown. */
  private emit(l: LeafLoss, share: number): void {
    this.owed += l.area * LEAVES.tracersPerM2 * share;
    const n = Math.floor(this.owed);
    this.owed -= n;
    for (let k = 0; k < n; k++) {
      const i = this.take();
      if (i < 0) return;
      // A point in the crown's ellipsoid.
      let x = 0, y = 0, z = 0;
      do {
        x = 2 * this.rng() - 1;
        y = 2 * this.rng() - 1;
        z = 2 * this.rng() - 1;
      } while (x * x + y * y + z * z > 1);
      const o = i * 3;
      this.positions[o] = l.x + x * l.rw;
      this.positions[o + 1] = Math.max(REST_Y, l.y + y * l.rh);
      this.positions[o + 2] = l.z + z * l.rw;
      // Leaf colors as seen in the air: a hardwood's leaves tumble showing their pale undersides
      // as often as their tops, and lit through from behind; a pine's needles darker (linear RGB).
      const v = this.rng();
      if (l.pine) this.colors.set([0.06 + 0.04 * v, 0.13 + 0.06 * v, 0.05], o);
      else if (this.rng() < 0.4) this.colors.set([0.3 + 0.12 * v, 0.4 + 0.1 * v, 0.17 + 0.06 * v], o);
      else this.colors.set([0.14 + 0.16 * v * v, 0.3 + 0.12 * v, 0.05 + 0.03 * v], o);
      this.state[i] = FLYING;
      this.wind[o] = NaN;
      if (i + 1 > this.inUse) this.inUse = i + 1;
    }
  }

  /** Advance the flying tracers by dt seconds of sim time: the wind plus the settling speed. */
  update(dt: number, s: TornadoState, terrain: Terrain, maxY: number): void {
    if (dt <= 0) return;
    const n = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const h = dt / n;
    const p = { x: 0, y: 0, z: 0 };
    const { positions: P, wind: W } = this;
    // Whose turn it is: those for which a multiple of MAX_SUBSTEP lies in this part of their flight.
    const from = this.flown;
    this.flown += dt;
    const turn = (j: number, k: number) => Math.floor((j === n ? this.flown : from + j * h) / MAX_SUBSTEP + k / TURNS);
    const turns = Array.from({ length: n }, (_, j) => Uint8Array.from({ length: TURNS }, (_, k) => +(turn(j + 1, k) > turn(j, k))));
    for (let i = 0; i < this.inUse; i++) {
      if (this.state[i] !== FLYING) continue;
      const o = i * 3;
      p.x = P[o]!;
      p.y = P[o + 1]!;
      p.z = P[o + 2]!;
      let landed = false;
      for (let j = 0; j < n; j++) {
        if (turns[j]![i % TURNS] || W[o] !== W[o]) {
          const w = windAt(p, s, terrain);
          W[o] = w.x;
          W[o + 1] = w.y;
          W[o + 2] = w.z;
          this.lookups++;
        }
        p.x += W[o]! * h;
        p.y += (W[o + 1]! - LEAVES.fallSpeed) * h;
        p.z += W[o + 2]! * h;
        if (p.y <= REST_Y) {
          p.y = REST_Y;
          landed = true;
          break;
        }
      }
      if (landed) this.state[i] = LANDED;
      else if (p.y > maxY || Math.hypot(p.x - s.center.x, p.z - s.center.z) > FAR) {
        // Lofted into the storm or carried out of the scene: gone from view.
        this.state[i] = FREE;
        p.y = HIDDEN_Y;
      }
      P[o] = p.x;
      P[o + 1] = p.y;
      P[o + 2] = p.z;
    }
  }
}

export interface LeafLayer {
  readonly points: THREE.Points;
  readonly field: LeafField;
  /** Release the leaves of these losses, then advance to sim time t (time going back clears). */
  update(t: number, losses: readonly LeafLoss[], s: TornadoState, terrain: Terrain, cloudBase: number): void;
  setCap(cap: number): void;
}

/** The sprite's layout: its size (px), each leaf's half axes, and their centers and turns. */
const SPRITE = {
  size: 64,
  leaf: [9, 4.5],
  at: [
    [18, 16, 0.4],
    [44, 12, 2.1],
    [32, 32, 1.2],
    [12, 44, 2.6],
    [48, 40, 0.9],
    [30, 54, 1.8],
  ],
} as const;
/** The share of the sprite its leaves cover. */
export const LEAF_COVER = (SPRITE.at.length * Math.PI * SPRITE.leaf[0] * SPRITE.leaf[1]) / SPRITE.size ** 2;
/** Alpha below which a sprite's pixel isn't drawn. Seen small, a sprite's pixels average toward
 *  LEAF_COVER: a cut above that drops every leaf farther than about 80 m. */
export const LEAF_CUT = 0.6 * LEAF_COVER;

/** A tracer's sprite: a loose cluster of six leaves (white; the tracer's color tints it), cut out
 *  so a near tracer reads as leaves, not a block. Fixed layout (not random): the view's own. */
function leafSprite(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = SPRITE.size;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#fff";
  for (const [x, y, a] of SPRITE.at) {
    g.beginPath();
    g.ellipse(x, y, SPRITE.leaf[0], SPRITE.leaf[1], a, 0, 2 * Math.PI);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

export function createLeafLayer(count: number): LeafLayer {
  const field = new LeafField(count);
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(field.positions, 3);
  const col = new THREE.BufferAttribute(field.colors, 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  col.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", pos);
  geo.setAttribute("color", col);
  const sprite = leafSprite();
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ size: LEAVES.size, sizeAttenuation: true, vertexColors: true, map: sprite, alphaTest: sprite ? LEAF_CUT : 0 }));
  points.frustumCulled = false;
  let last = -Infinity;
  return {
    points,
    field,
    update(t, losses, s, terrain, cloudBase) {
      if (t < last) field.clear();
      const dt = Number.isFinite(last) ? Math.max(0, t - last) : 0;
      last = t;
      field.release(losses);
      field.update(dt, s, terrain, 0.8 * cloudBase);
      geo.setDrawRange(0, field.inUse);
      // (REND-38: the slots in use, and only when there are leaves.)
      if (dt > 0 || losses.length) markSlots(pos, 0, field.inUse);
      if (losses.length) markSlots(col, 0, field.inUse);
    },
    setCap(cap) {
      field.limit = Math.max(1, Math.min(cap, field.count));
    },
  };
}
