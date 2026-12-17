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

const FREE = 0;
const FLYING = 1;
const LANDED = 2;
/** Height a landed leaf lies at (m): just above the ground. */
const REST_Y = 0.05;
/** A flying leaf farther than this from the core (m) has left the scene. */
const FAR = 8000;
/** Advection substep at most (s), as the dust's. */
const MAX_SUBSTEP = 0.05;

export class LeafField {
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  readonly state: Uint8Array;
  /** Tracers in use at most (a tier's cap; render only). */
  limit: number;
  private readonly rng: () => number;
  /** The next slot, in release order: at the cap the oldest tracer is reused, flying or landed,
   *  so the ones shown are the newest (near the tornado). */
  private next = 0;
  /** Fractional tracers owed, carried between losses so small losses add up. */
  private owed = 0;
  /** Highest slot in use (+1): what needs drawing. */
  inUse = 0;

  constructor(
    readonly count: number,
    private readonly seed = 0x1eaf,
  ) {
    this.positions = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    this.state = new Uint8Array(count);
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

  /** The slot for a new tracer: the next in release order, within the limit. */
  private take(): number {
    if (this.next >= this.limit) this.next = 0;
    return this.next++;
  }

  /** Release the leaves of one tree's loss: LEAVES.tracersPerM2 per m² stripped, from points
   *  spread through its crown. */
  emit(l: LeafLoss): void {
    this.owed += l.area * LEAVES.tracersPerM2;
    const n = Math.floor(this.owed);
    this.owed -= n;
    for (let k = 0; k < n; k++) {
      const i = this.take();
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
      // Leaf colors: a hardwood's mid greens, some yellowed or showing pale undersides; a pine's
      // dark needles (linear RGB).
      const v = this.rng();
      if (l.pine) this.colors.set([0.03 + 0.02 * v, 0.07 + 0.03 * v, 0.03], o);
      else this.colors.set([0.07 + 0.12 * v * v, 0.16 + 0.1 * v, 0.03 + 0.02 * v], o);
      this.state[i] = FLYING;
      if (i + 1 > this.inUse) this.inUse = i + 1;
    }
  }

  /** Advance the flying tracers by dt seconds of sim time: the wind plus the settling speed. */
  update(dt: number, s: TornadoState, terrain: Terrain, maxY: number): void {
    if (dt <= 0) return;
    const n = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const h = dt / n;
    const p = { x: 0, y: 0, z: 0 };
    const P = this.positions;
    for (let i = 0; i < this.inUse; i++) {
      if (this.state[i] !== FLYING) continue;
      const o = i * 3;
      p.x = P[o]!;
      p.y = P[o + 1]!;
      p.z = P[o + 2]!;
      let landed = false;
      for (let j = 0; j < n; j++) {
        const w = windAt(p, s, terrain);
        p.x += w.x * h;
        p.y += (w.y - LEAVES.fallSpeed) * h;
        p.z += w.z * h;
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

export function createLeafLayer(count: number): LeafLayer {
  const field = new LeafField(count);
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(field.positions, 3);
  const col = new THREE.BufferAttribute(field.colors, 3);
  pos.setUsage(THREE.DynamicDrawUsage);
  col.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("position", pos);
  geo.setAttribute("color", col);
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ size: LEAVES.size, sizeAttenuation: true, vertexColors: true }));
  points.frustumCulled = false;
  let last = -Infinity;
  return {
    points,
    field,
    update(t, losses, s, terrain, cloudBase) {
      if (t < last) field.clear();
      const dt = Number.isFinite(last) ? Math.max(0, t - last) : 0;
      last = t;
      for (const l of losses) field.emit(l);
      field.update(dt, s, terrain, 0.8 * cloudBase);
      geo.setDrawRange(0, field.inUse);
      pos.needsUpdate = true;
      if (losses.length) col.needsUpdate = true;
    },
    setCap(cap) {
      field.limit = Math.max(1, Math.min(cap, field.count));
    },
  };
}
