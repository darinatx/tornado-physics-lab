/**
 * Instances of one shape for things whose number of parts changes (Spec 06, REND-44): each thing's parts have a run of slots of their own
 * (SlotRuns), in the order of the ground's cells (REND-51). Only what was written goes to the graphics card (REND-38).
 */
import * as THREE from "three";
import { grown } from "../core/math/grow";
import { CellDraws } from "./cellDraws";
import type { inCells, Simple } from "./cellDraws";
import { SlotRuns } from "./slotRuns";
import { ChangedSlots } from "./uploads";

/** A box or another unit shape: its middle, turn, size (m) and color. */
export interface Placed {
  readonly p: readonly [number, number, number];
  readonly q: readonly [number, number, number, number];
  readonly s: readonly [number, number, number];
  readonly color: number;
}

/** Room for this many times the parts there are at first: a house in pieces takes up to three times a whole one's. */
const ROOM = 2;
/** Room to spare by this factor isn't worth new buffers. */
const SPARE = 1.1;
/** Runs left behind are closed up once they are this share of those in use. */
const WASTE = 0.5;
/** Things added later are looked at so many together. */
const TOGETHER = 32;

const m = new THREE.Matrix4();
const pos = new THREE.Vector3();
const q = new THREE.Quaternion();
const scl = new THREE.Vector3();
const zero = new THREE.Matrix4().makeScale(0, 0, 0);
const color = new THREE.Color();

export class RunMesh {
  mesh: THREE.InstancedMesh | null = null;
  private things = 0;
  private runs = new SlotRuns(0);
  /** Each thing's place in the order of the cells, and where each cell's begin there. */
  private rank = new Uint32Array(0);
  private from: number[] = [0];
  private changed = new ChangedSlots();
  private cells: CellDraws | null = null;

  constructor(
    private readonly group: THREE.Group,
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    /** Slots a thing gets at a time. */
    private readonly step?: number,
    /** What is drawn of a part far off. */
    private readonly simple: Simple | null = null,
  ) {}

  /** All things afresh: `lists[i]` are thing i's parts; with room for twice as many, or twice `least`. (None: no mesh.) */
  build(lists: readonly (readonly Placed[])[], { order, from }: ReturnType<typeof inCells>, least = 0): void {
    this.cells?.dispose();
    this.mesh = this.cells = null;
    this.things = 0;
    if (!lists.length) return;
    this.runs = new SlotRuns(lists.length, this.step);
    this.from = [...from];
    this.things = lists.length;
    this.rank = new Uint32Array(lists.length);
    order.forEach((i, r) => {
      this.rank[i] = r;
      this.runs.fit(r, lists[i]!.length);
    });
    this.make(ROOM * Math.max(this.runs.end, least));
    lists.forEach((l, i) => this.put(this.runs.start(this.rank[i]!), this.runs.room(this.rank[i]!), l));
  }

  /** More things after those there are, in cells of their own as they come. */
  append(lists: readonly (readonly Placed[])[]): void {
    const n = this.things;
    if (!this.mesh) {
      this.build(lists, { order: Uint32Array.from(lists.keys()), from: [0, lists.length] });
      return;
    }
    if (!lists.length) return;
    this.rank = grown(this.rank, n + lists.length);
    this.from.pop();
    if (n - this.from[this.from.length - 1]! >= TOGETHER) this.from.push(n);
    this.from.push(n + lists.length);
    lists.forEach((l, k) => {
      this.things = n + k + 1;
      this.runs.grow(this.things);
      this.rank[n + k] = n + k;
      this.write(n + k, l);
    });
  }

  /** Thing i's parts now. `tight`: with no more room than they need. */
  write(i: number, list: readonly Placed[], tight = false): void {
    const { runs } = this;
    const r = this.rank[i]!;
    const left = runs.fit(r, list.length, tight);
    if (runs.end > this.mesh!.instanceMatrix.count) this.move(ROOM * runs.held);
    else if (left) this.put(left.start, left.room, []);
    this.put(runs.start(r), runs.room(r), list);
  }

  /** Have what was written sent. */
  done(): void {
    const { runs, mesh, cells } = this;
    if (!mesh) return;
    if (runs.end > (1 + WASTE) * runs.held) {
      const [m0, c0] = this.numbers();
      this.pack(m0.slice(0, 16 * runs.end), c0.slice(0, 3 * runs.end));
      cells!.reset(this.starts());
    }
    mesh.count = runs.end;
    cells!.wrote(this.changed.mark(mesh.instanceMatrix, mesh.instanceColor));
  }

  /** Take its meshes away. */
  dispose(): void {
    this.cells?.dispose();
    this.mesh = this.cells = null;
    this.things = 0;
  }

  show(frustum: THREE.Frustum, far?: number): void {
    this.cells?.show(frustum, far);
  }

  private numbers(): [Float32Array, Float32Array] {
    return [this.mesh!.instanceMatrix.array as Float32Array, this.mesh!.instanceColor!.array as Float32Array];
  }

  private make(slots: number): void {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, Math.max(slots, 1));
    mesh.name = this.geometry.name;
    mesh.frustumCulled = false;
    mesh.setColorAt(0, color.setHex(0xffffff));
    this.group.add(mesh);
    this.mesh = mesh;
    this.changed = new ChangedSlots();
    this.cells = new CellDraws(mesh, this.starts(), null, this.simple);
  }

  /** The slot at which each cell's begin (as built or closed up). */
  private starts(): number[] {
    const { from, runs } = this;
    return from.map((r, k) => (k < from.length - 1 ? runs.start(r) : runs.end));
  }

  /** Nothing is written here any more: no more room than the parts take. (`done` after it.) */
  tighten(): void {
    if (this.mesh && this.mesh.instanceMatrix.count > SPARE * this.runs.held) this.move(this.runs.held);
  }

  /** To buffers of this many slots. */
  private move(slots: number): void {
    const [m0, c0] = this.numbers();
    const { children } = this.group;
    const place = children.indexOf(this.mesh!);
    this.cells!.dispose();
    this.make(slots);
    // (In the old one's place among the layer's meshes.)
    children.splice(place, 0, children.pop()!);
    this.pack(m0, c0);
    this.cells!.reset(this.starts());
  }

  /** Close up the runs left behind; the numbers so far are in `m0` and `c0`. */
  private pack(m0: Float32Array, c0: Float32Array): void {
    const [m1, c1] = this.numbers();
    this.runs.pack((a, b, room) => {
      m1.set(m0.subarray(16 * a, 16 * (a + room)), 16 * b);
      c1.set(c0.subarray(3 * a, 3 * (a + room)), 3 * b);
    });
    this.changed.add(0, this.runs.end);
  }

  /** The parts from slot `at` on, and nothing in the rest of their `room`. */
  private put(at: number, room: number, list: readonly Placed[]): void {
    const mesh = this.mesh!;
    this.changed.add(at, room);
    for (let j = 0; j < room; j++) {
      const inst = list[j];
      if (!inst) {
        mesh.setMatrixAt(at + j, zero);
        continue;
      }
      mesh.setMatrixAt(at + j, m.compose(pos.set(...inst.p), q.set(...inst.q), scl.set(...inst.s)));
      mesh.setColorAt(at + j, color.setHex(inst.color));
    }
  }
}
