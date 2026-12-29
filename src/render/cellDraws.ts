/**
 * Of a town, only what can be in the picture is drawn (Spec 06 v1.54, REND-51). A layer keeps one buffer a shape, as before, but in the order of
 * the ground's cells; what is drawn of it are runs of cells in view. Each run of slots knows the bounds of what is in it now, wherever the
 * storm has put it.
 */
import * as THREE from "three";
import { FAR_SHAPES, TOWN_CELLS } from "../config/render";

/** Things in the order of the cells they stand in, row by row (north to south, each west to east): `order[rank]` is the thing. `from`: the
 *  rank at which each cell with something in it begins, and one more at the end. */
export function inCells(n: number, place: (i: number) => { x: number; z: number }): { order: Uint32Array; from: number[] } {
  const S = TOWN_CELLS.size;
  const HALF = 2048;
  const at = (v: number) => Math.max(0, Math.min(2 * HALF - 1, Math.floor(v / S) + HALF));
  // (The cell and the thing in one number, so that a typed array sorts them.)
  const BIT = 2 ** 24;
  const keys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const { x, z } = place(i);
    keys[i] = (at(z) * 2 * HALF + at(x)) * BIT + i;
  }
  keys.sort();
  const order = new Uint32Array(n);
  const from: number[] = [];
  let last = -1;
  for (let r = 0; r < n; r++) {
    const cell = Math.floor(keys[r]! / BIT);
    order[r] = keys[r]! - cell * BIT;
    if (cell !== last) from.push(r);
    last = cell;
  }
  from.push(n);
  return { order, from };
}

/** How a range of slots is drawn: not at all, in full, or in the simple shape of what is far off. */
export type Drawn = 0 | 1 | 2;

/** The runs [first range, end, how] of ranges to draw: those in view, and what is hidden between two of a kind where that costs less than one more
 *  draw (`gap`: slots). */
export function drawnRuns(ranges: number, start: (r: number) => number, how: (r: number) => Drawn, gap: (how: Drawn) => number): [number, number, Drawn][] {
  const out: [number, number, Drawn][] = [];
  for (let r = 0; r < ranges; r++) {
    const h = how(r);
    if (!h) continue;
    const last = out[out.length - 1];
    if (last && last[2] === h && start(r) - start(last[1]) <= gap(h)) last[1] = r + 1;
    else out.push([r, r + 1, h]);
  }
  return out;
}

/** The shape of a thing from where on `size` (m), the largest part of it that this shape leaves out, covers less than FAR_SHAPES.pixels (REND-55);
 *  null: nothing of it shows from there on. */
export interface Simple {
  readonly shape: THREE.BufferGeometry | null;
  readonly size: number;
}

/** Which numbers a block holds: those of `of`, from slot `first` on. */
export interface BlockOf {
  of: THREE.InstancedBufferAttribute;
  first: number;
}

/**
 * A layer's numbers on the graphics card, in blocks of TOWN_CELLS.block slots with a buffer each (REND-54). The card is given a copy of a whole buffer
 * when a part of it changes while a picture is still being drawn from it: so the buffers are small. Here they are one array still.
 */
class Blocks {
  private readonly blocks: (THREE.InstancedInterleavedBuffer & BlockOf)[] = [];
  constructor(private readonly of: THREE.InstancedBufferAttribute) {
    const [n, S] = [TOWN_CELLS.block, of.itemSize];
    for (let first = 0; first < of.count; first += n) {
      const part = (of.array as Float32Array).subarray(first * S, Math.min(first + n, of.count) * S);
      this.blocks.push(Object.assign(new THREE.InstancedInterleavedBuffer(part, S).setUsage(of.usage) as THREE.InstancedInterleavedBuffer, { of, first }));
    }
  }
  /** The numbers from this slot on, to the end of its block. three.js can't begin an instanced draw at an instance, but an interleaved buffer's
   *  attribute has an offset. */
  from(slot: number): THREE.InterleavedBufferAttribute {
    const b = this.blocks[Math.floor(slot / TOWN_CELLS.block)]!;
    return new THREE.InterleavedBufferAttribute(b, this.of.itemSize, (slot - b.first) * this.of.itemSize, this.of.normalized);
  }
  /** Slots [a, b) were written: have them sent when their blocks are drawn next, all from the first to the last of a block in one go. */
  wrote(a: number, b: number): void {
    const [n, S] = [TOWN_CELLS.block, this.of.itemSize];
    // (Nobody sends the whole.)
    this.of.clearUpdateRanges();
    for (let k = Math.floor(a / n); k * n < b && k < this.blocks.length; k++) {
      const block = this.blocks[k]!;
      const last = block.updateRanges[0];
      const lo = Math.min(Math.max(a - k * n, 0) * S, last?.start ?? Infinity);
      const hi = Math.max(Math.min(b - k * n, n) * S, last ? last.start + last.count : 0);
      block.clearUpdateRanges();
      block.addUpdateRange(lo, hi - lo);
      block.needsUpdate = true;
    }
  }
}
const instanced = (a: unknown): a is THREE.InstancedBufferAttribute => (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute === true;

/** What a slot draws, where it isn't its shape under its matrix: calls `point` with points whose box holds it. */
export type SlotReach = (slot: number, point: (x: number, y: number, z: number) => void) => void;
const countOf = (o: THREE.Mesh): number => (o instanceof THREE.InstancedMesh ? o.count : (o.geometry as THREE.InstancedBufferGeometry).instanceCount);

/** Room for `n` instances at least in a mesh drawn by cells; those there are stay. Returns whether its buffers are new ones. */
export function makeRoom(mesh: THREE.InstancedMesh, n: number, cells: CellDraws | null = null): boolean {
  if (n <= mesh.instanceMatrix.count) return false;
  // (The old ones off the graphics card.)
  mesh.dispose();
  mesh.instanceMatrix = roomier(mesh.instanceMatrix, n);
  if (mesh.instanceColor) mesh.instanceColor = roomier(mesh.instanceColor, n);
  cells?.regrown();
  return true;
}
/** A copy with room for half as many again as `n`. */
export function roomier(a: THREE.InstancedBufferAttribute, n: number): THREE.InstancedBufferAttribute {
  const all = new Float32Array(Math.ceil(1.5 * n) * a.itemSize);
  all.set(a.array);
  return new THREE.InstancedBufferAttribute(all, a.itemSize).setUsage(a.usage) as THREE.InstancedBufferAttribute;
}

/** Draws an instanced mesh by ranges of its slots. The mesh itself holds the numbers and is no longer drawn once `show` has been called. */
export class CellDraws {
  /** The slot at which each range begins, and one more at the end. */
  private from: number[] = [0];
  /** What each range holds: least and greatest x, y, z (m). Empty: least above greatest. */
  private box = new Float64Array(0);
  private measured = false;
  /** Ranges written since they were measured: their bounds may be too wide by now. */
  private readonly stale = new Set<number>();
  /** The meshes that draw from each slot on: in full under twice its number, simple under the next. */
  private readonly views = new Map<number, THREE.Mesh>();
  private shown: THREE.Mesh[] = [];
  /** The numbers on the graphics card, by the attribute they are. */
  private readonly blocks = new Map<THREE.InstancedBufferAttribute, Blocks>();
  private shape: THREE.BufferGeometry | null = null;
  private color: THREE.InstancedBufferAttribute | null = null;
  /** The shape's middle and half size, and its triangles. */
  private readonly mid = new THREE.Vector3();
  private readonly half = new THREE.Vector3();
  private triangles = 1;
  /** Things whose simple shape differs by `Simple.size` m or less change over from so many meters on, over that of FAR_SHAPES.size. */
  private readonly share: number;

  /** `from`: the slot at which each cell's begin, and one more at the end. Slots past it (made later) are taken `TOWN_CELLS.tail` at a time. */
  constructor(
    readonly mesh: THREE.InstancedMesh | THREE.Mesh<THREE.InstancedBufferGeometry>,
    from: readonly number[],
    private readonly reach: SlotReach | null = null,
    private readonly simple: Simple | null = null,
  ) {
    this.share = simple ? simple.size / FAR_SHAPES.size : Infinity;
    this.reset(from);
  }

  /** Other slots for the cells: everything is measured again. */
  reset(from: readonly number[]): void {
    this.from = [...from];
    this.measured = false;
    this.stale.clear();
    this.clear();
  }

  /** More cells after those there are: the slots at which they begin, and one more at the end. */
  add(from: readonly number[]): void {
    const had = this.from.length - 1;
    this.from.pop();
    this.from.push(...from);
    if (this.measured) this.fresh(had);
  }

  /** The mesh has larger buffers now, with the same numbers in them. */
  regrown(): void {
    this.clear(true);
    if (this.mesh instanceof THREE.InstancedMesh) this.color = this.mesh.instanceColor;
  }

  /** These runs of slots [from, to) were written. */
  wrote(runs: readonly (readonly [number, number])[]): void {
    for (const o of this.blocks.values()) for (const [a, b] of runs) o.wrote(a, b);
    if (!this.measured) return;
    for (const [a, b] of runs) {
      this.grow(b);
      let r = this.rangeOf(a);
      for (let s = a; s < b; s++) {
        while (s >= this.from[r + 1]!) r++;
        this.stale.add(r);
        this.extend(r, s);
      }
    }
  }

  /** Draw what is in view. `far`: from how far on shapes are simple (m, Eye.far); without it all are in full. */
  show(frustum: THREE.Frustum, far = Infinity): void {
    const { mesh } = this;
    this.refresh();
    mesh.visible = false;
    const n = countOf(mesh);
    let ranges = this.from.length - 1;
    while (ranges > 0 && this.from[ranges - 1]! >= n) ranges--;
    const P = frustum.planes;
    const simpleFrom = this.simple ? far * this.share : Infinity;
    const how = (r: number): Drawn => {
      const [o, B] = [6 * r, this.box];
      if (B[o]! > B[o + 3]!) return 0;
      for (let k = 0; k < 6; k++) {
        // (Not the far side: the storm's picture reaches farther than the camera does here.)
        if (k === 4) continue;
        const { normal: v, constant } = P[k]!;
        // (Its corner farthest along the plane's normal.)
        if (v.x * B[v.x > 0 ? o + 3 : o]! + v.y * B[v.y > 0 ? o + 4 : o + 1]! + v.z * B[v.z > 0 ? o + 5 : o + 2]! + constant < 0) return 0;
      }
      if (simpleFrom === Infinity) return 1;
      // (How deep in the picture its nearest corner is: its size there goes by that.)
      const { normal: v, constant } = P[5]!;
      const deep = v.x * B[v.x > 0 ? o : o + 3]! + v.y * B[v.y > 0 ? o + 1 : o + 4]! + v.z * B[v.z > 0 ? o + 2 : o + 5]! + constant;
      return deep < simpleFrom ? 1 : this.simple!.shape ? 2 : 0;
    };
    const { shape } = this.simple ?? { shape: null };
    const few = shape ? (shape.index ?? shape.attributes.position!).count / 3 : 1;
    for (const v of this.shown) v.visible = false;
    this.shown = [];
    for (const [a, b, kind] of drawnRuns(ranges, (r) => this.from[r]!, how, (h) => TOWN_CELLS.gap / (h === 2 ? few : this.triangles))) {
      const end = Math.min(n, this.from[b]!);
      // (A draw reads one block.)
      for (let start = this.from[a]!, next = 0; start < end; start = next) {
        next = Math.min(end, (Math.floor(start / TOWN_CELLS.block) + 1) * TOWN_CELLS.block);
        const v = this.views.get(2 * start + kind - 1) ?? this.make(start, kind === 2 ? shape! : mesh.geometry, 2 * start + kind - 1);
        if (v instanceof THREE.InstancedMesh) v.count = next - start;
        else (v.geometry as THREE.InstancedBufferGeometry).instanceCount = next - start;
        v.visible = true;
        this.shown.push(v);
      }
    }
  }

  /** Take it all away, the mesh too: its numbers off the graphics card, and its shape with them unless other meshes use it. */
  dispose(shapeToo = false): void {
    this.clear(true, shapeToo);
    this.mesh.removeFromParent();
    if (this.mesh instanceof THREE.InstancedMesh) this.mesh.dispose();
  }

  /** Take the meshes that draw away. three.js takes a geometry's buffers off the card with it: so only what is asked for is left in it. */
  private clear(numbers = false, shape = false): void {
    for (const v of this.views.values()) {
      v.removeFromParent();
      const g = v.geometry;
      if (!shape) g.index = null;
      for (const [name, a] of Object.entries(g.attributes)) if (!((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? numbers : shape)) g.deleteAttribute(name);
      if (numbers && v instanceof THREE.InstancedMesh) v.dispose();
      g.dispose();
    }
    this.views.clear();
    this.shown = [];
    if (numbers) this.blocks.clear();
  }

  /** An attribute's numbers from this slot on. */
  private numbers(a: THREE.InstancedBufferAttribute, slot: number): THREE.InterleavedBufferAttribute {
    const o = this.blocks.get(a) ?? new Blocks(a);
    this.blocks.set(a, o);
    return o.from(slot);
  }

  /** `shape`: with what a thing has of its own if it isn't the mesh's own geometry. */
  private make(slot: number, shape: THREE.BufferGeometry, key: number): THREE.Mesh {
    const { mesh } = this;
    const whole = mesh instanceof THREE.InstancedMesh ? mesh : null;
    // (A geometry of its own, though the shape is shared: else each draw would bind all buffers anew.)
    const g = whole ? new THREE.BufferGeometry() : new THREE.InstancedBufferGeometry();
    g.index = shape.index;
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, instanced(a) ? this.numbers(a, slot) : a);
    const v = whole ? new THREE.InstancedMesh(g, mesh.material, 0) : new THREE.Mesh(g, mesh.material);
    if (v instanceof THREE.InstancedMesh) {
      v.instanceMatrix = this.numbers(whole!.instanceMatrix, slot) as unknown as THREE.InstancedBufferAttribute;
      if (whole!.instanceColor) v.instanceColor = this.numbers(whole!.instanceColor, slot) as unknown as THREE.InstancedBufferAttribute;
      // (For the order things are drawn in; three.js would look at every instance.)
      v.boundingSphere = new THREE.Sphere();
    } else {
      // (See-through things are drawn from far to near: these in the place they have always had.)
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      g.boundingSphere = mesh.geometry.boundingSphere;
    }
    v.frustumCulled = false;
    v.matrixAutoUpdate = false;
    v.renderOrder = mesh.renderOrder;
    mesh.parent!.add(v);
    this.views.set(key, v);
    return v;
  }

  /** Bring the bounds up to date: all at first, later one range a picture. */
  private refresh(): void {
    const { mesh } = this;
    const g = mesh.geometry;
    const color = mesh instanceof THREE.InstancedMesh ? mesh.instanceColor : null;
    if (g !== this.shape || color !== this.color) {
      this.clear();
      this.shape = g;
      this.color = color;
      if (!g.boundingBox) g.computeBoundingBox();
      g.boundingBox!.getCenter(this.mid);
      g.boundingBox!.getSize(this.half).multiplyScalar(0.5);
      this.triangles = (g.index ?? g.attributes.position!).count / 3;
      this.measured = false;
    }
    if (!this.measured) {
      this.measured = true;
      this.stale.clear();
      this.box = new Float64Array(6 * (this.from.length - 1));
      this.grow(countOf(mesh));
      for (let r = 0; r < this.from.length - 1; r++) this.measure(r);
      return;
    }
    for (const r of this.stale) {
      this.stale.delete(r);
      this.measure(r);
      break;
    }
  }

  private measure(r: number): void {
    this.empty(r);
    const end = Math.min(this.from[r + 1]!, countOf(this.mesh));
    for (let s = this.from[r]!; s < end; s++) this.extend(r, s);
  }

  private empty(r: number): void {
    this.box.fill(Infinity, 6 * r, 6 * r + 3);
    this.box.fill(-Infinity, 6 * r + 3, 6 * r + 6);
  }

  /** Slot s belongs in range r's bounds. */
  private extend(r: number, s: number): void {
    const [o, B] = [6 * r, this.box];
    if (this.reach) {
      this.reach(s, (x, y, z) => {
        const at = [x, y, z];
        for (let k = 0; k < 3; k++) {
          if (at[k]! < B[o + k]!) B[o + k] = at[k]!;
          if (at[k]! > B[o + 3 + k]!) B[o + 3 + k] = at[k]!;
        }
      });
      return;
    }
    const e = (this.mesh as THREE.InstancedMesh).instanceMatrix.array;
    const [i, c, h] = [16 * s, this.mid, this.half];
    // (Nothing in this slot.)
    if (!e[i] && !e[i + 1] && !e[i + 2]) return;
    for (let k = 0; k < 3; k++) {
      const [a, b, d] = [e[i + k]!, e[i + 4 + k]!, e[i + 8 + k]!];
      const at = a * c.x + b * c.y + d * c.z + e[i + 12 + k]!;
      const reach = Math.abs(a) * h.x + Math.abs(b) * h.y + Math.abs(d) * h.z;
      if (at - reach < B[o + k]!) B[o + k] = at - reach;
      if (at + reach > B[o + 3 + k]!) B[o + 3 + k] = at + reach;
    }
  }

  /** Ranges for slots up to `n`. */
  private grow(n: number): void {
    const had = this.from.length - 1;
    while (this.from[this.from.length - 1]! < n) this.from.push(this.from[this.from.length - 1]! + TOWN_CELLS.tail);
    this.fresh(had);
  }

  /** Nothing is known of the ranges from this one on. */
  private fresh(had: number): void {
    const now = this.from.length - 1;
    if (6 * now > this.box.length) {
      const box = new Float64Array(6 * 2 * now);
      box.set(this.box.subarray(0, 6 * had));
      this.box = box;
    }
    for (let r = had; r < now; r++) this.empty(r);
  }

  private rangeOf(slot: number): number {
    let [a, b] = [0, this.from.length - 1];
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (this.from[m]! <= slot) a = m;
      else b = m;
    }
    return a;
  }
}
