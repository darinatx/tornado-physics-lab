/**
 * Which houses and trees are far enough from the camera for a simpler shape (Spec 06 v1.48, REND-45): those where `FAR_SHAPES.size` covers
 * less than `FAR_SHAPES.pixels` of the picture.
 */
import * as THREE from "three";
import { FAR_SHAPES } from "../config/render";
import { grown } from "../core/math/grow";

/** Where the picture is taken from (world, m), and from how far on shapes are simple there (m). */
export interface Eye {
  x: number;
  y: number;
  z: number;
  far: number;
}

/** From how far on `FAR_SHAPES.size` is smaller than `FAR_SHAPES.pixels`, in a picture `height` pixels tall with a view of `fov` degrees. */
export function simpleFrom(fov: number, height: number): number {
  const pixel = (2 * Math.tan((fov * Math.PI) / 360)) / Math.max(height, 1);
  return FAR_SHAPES.size / (FAR_SHAPES.pixels * pixel);
}

/** A unit box without its edges: the two sides across its thickness (local Y), a third of its triangles (REND-55). */
export function flatBox(box: THREE.BoxGeometry): THREE.BufferGeometry {
  const g = box.clone().toNonIndexed();
  const N = g.attributes.normal!;
  g.setIndex(Array.from({ length: N.count }, (_, k) => k).filter((k) => Math.abs(N.getY(k)) > 0.5));
  return g;
}

/** The near and the far ones of `n` things that keep their places, as the camera moves. */
export class FarList {
  /** 1: far. */
  far: Uint8Array;
  private seen: Eye | null = null;
  /** Some were left for the next draw. */
  private more = false;

  constructor(
    private n: number,
    private readonly place: (i: number) => { x: number; z: number },
  ) {
    this.far = new Uint8Array(n);
  }

  /** There are `n` things now; the new ones are as this eye sees them. */
  grow(n: number, eye: Eye | null): void {
    this.far = grown(this.far, n);
    for (let i = this.n; i < n && eye; i++) {
      const p = this.place(i);
      this.far[i] = Number((p.x - eye.x) ** 2 + eye.y ** 2 + (p.z - eye.z) ** 2 > eye.far ** 2);
    }
    this.n = n;
  }

  /** The things that became near or far, the nearest first and at most `most`: the rest come at the next draws. */
  crossed(eye: Eye | null, most = Infinity): number[] {
    if (!eye) return [];
    const { seen } = this;
    if (!this.more && seen && seen.far === eye.far && Math.hypot(eye.x - seen.x, eye.y - seen.y, eye.z - seen.z) < FAR_SHAPES.again * eye.far) return [];
    this.seen = { ...eye };
    // (Near again only when clearly nearer, or one at the limit would go back and forth.)
    const [out, back] = [eye.far ** 2, ((1 - FAR_SHAPES.margin) * eye.far) ** 2];
    const over: { i: number; d: number }[] = [];
    for (let i = 0; i < this.n; i++) {
      const p = this.place(i);
      const d = (p.x - eye.x) ** 2 + eye.y ** 2 + (p.z - eye.z) ** 2;
      if (this.far[i] ? d < back : d > out) over.push({ i, d });
    }
    this.more = over.length > most;
    if (this.more) over.sort((a, b) => a.d - b.d).length = most;
    for (const { i } of over) this.far[i]! ^= 1;
    return over.map(({ i }) => i);
  }
}
