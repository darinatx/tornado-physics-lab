import type * as THREE from "three";
import { WebGLAttributes } from "three/src/renderers/webgl/WebGLAttributes.js";

/**
 * The graphics card, as far as buffers go: three.js's own code for sending them, over a stand-in that keeps what it was
 * sent and counts it.
 */
export class Card {
  /** Bytes and calls since `take`. */
  private bytes = 0;
  private calls = 0;
  private held = new Map<object, Float32Array>();
  private bound: object | null = null;
  private attributes = this.fresh();

  private fresh() {
    const gl = {
      ARRAY_BUFFER: 1,
      FLOAT: 2,
      createBuffer: () => ({}),
      deleteBuffer: (b: object) => this.held.delete(b),
      bindBuffer: (_: number, b: object) => (this.bound = b),
      bufferData: (_: number, a: Float32Array) => {
        this.held.set(this.bound!, a.slice());
        this.count(a.byteLength);
      },
      bufferSubData: (_: number, at: number, a: Float32Array, from = 0, n = a.length) => {
        this.held.get(this.bound!)!.set(a.subarray(from, from + n), at / 4);
        this.count(4 * n);
      },
    };
    return new (WebGLAttributes as unknown as new (gl: unknown) => { update(a: THREE.BufferAttribute, type: number): void; get(a: THREE.BufferAttribute): { buffer: object } | undefined })(gl);
  }

  private count(bytes: number): void {
    this.bytes += bytes;
    this.calls++;
  }

  private static buffers(o: THREE.Object3D): THREE.BufferAttribute[] {
    const out: THREE.BufferAttribute[] = [];
    o.traverse((x) => {
      const m = x as THREE.InstancedMesh;
      if (!m.geometry) return;
      for (const a of Object.values(m.geometry.attributes)) out.push(a as THREE.BufferAttribute);
      if (m.instanceMatrix) out.push(m.instanceMatrix);
      if (m.instanceColor) out.push(m.instanceColor);
    });
    return out;
  }

  /** What a draw sends before it draws `o`; returns the bytes and calls it took. */
  draw(o: THREE.Object3D): { bytes: number; calls: number } {
    this.bytes = this.calls = 0;
    for (const a of Card.buffers(o)) this.attributes.update(a, 1);
    return { bytes: this.bytes, calls: this.calls };
  }

  /** Buffers of `o` whose copy on the card isn't what the layer holds. */
  stale(o: THREE.Object3D): number {
    return Card.buffers(o).filter((a) => {
      const there = this.held.get(this.attributes.get(a)!.buffer)!;
      return a.array.length !== there.length || a.array.some((v, i) => v !== there[i]);
    }).length;
  }

  /** The graphics context is lost and comes back: nothing is on the card. */
  lose(): void {
    this.held.clear();
    this.attributes = this.fresh();
  }
}
